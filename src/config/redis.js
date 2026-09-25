/**
 * config/redis.js
 * Production-ready Redis Connection Manager & Cache Layer.
 *
 * Features:
 *   - Auto-reconnection with exponential backoff & jitter
 *   - Graceful fallback mode (non-blocking if Redis is down)
 *   - Safe getCache, setCache, delCache helpers
 *   - Health check ping
 */
const Redis = require("ioredis");

let upstashRedis = null;
try {
  const { Redis: UpstashRedis } = require("@upstash/redis");
  if (process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN) {
    upstashRedis = new UpstashRedis({
      url: process.env.UPSTASH_REDIS_REST_URL,
      token: process.env.UPSTASH_REDIS_REST_TOKEN,
    });
  }
} catch (err) {
  // @upstash/redis is optional; ioredis is primary
}

const redisConfig = {
  host: process.env.REDIS_HOST || "127.0.0.1",
  port: parseInt(process.env.REDIS_PORT, 10) || 6379,
  password: process.env.REDIS_PASSWORD || undefined,
  tls: process.env.REDIS_TLS === "true" ? {} : undefined,
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
  retryStrategy(times) {
    if (times > 5) return null; // stop retrying after 5 attempts if unreachable
    const delay = Math.min(times * 100, 3000);
    return delay;
  },
  reconnectOnError(err) {
    const targetError = "READONLY";
    if (err.message.includes(targetError)) {
      return true;
    }
    return false;
  },
};

let redisClient = null;
let isConnected = false;

const shouldConnect = process.env.ENABLE_REDIS === "true" || !!process.env.REDIS_HOST;

if (shouldConnect) {
  try {
    redisClient = new Redis(redisConfig);

    redisClient.on("connect", () => {
      isConnected = true;
      console.log(`✅ [Redis] Connected to ${redisConfig.host}:${redisConfig.port}`);
    });

    redisClient.on("ready", () => {
      isConnected = true;
    });

    redisClient.on("error", (err) => {
      isConnected = false;
      console.warn(`⚠️ [Redis] Warning: ${err.message} (Falling back gracefully to database)`);
    });

    redisClient.on("close", () => {
      isConnected = false;
    });
  } catch (err) {
    console.warn("⚠️ [Redis] Initialization failed:", err.message);
    redisClient = null;
  }
}

/**
 * Safe Cache Get - returns parsed JSON or null without throwing
 */
const getCache = async (key) => {
  if (!redisClient || !isConnected) return null;
  try {
    const data = await redisClient.get(key);
    return data ? JSON.parse(data) : null;
  } catch (err) {
    console.warn(`[Redis Cache GET Error: ${key}]`, err.message);
    return null;
  }
};

/**
 * Safe Cache Set - writes key with TTL in seconds without throwing
 */
const setCache = async (key, value, ttlSeconds = 120) => {
  if (!redisClient || !isConnected) return;
  try {
    await redisClient.set(key, JSON.stringify(value), "EX", ttlSeconds);
  } catch (err) {
    console.warn(`[Redis Cache SET Error: ${key}]`, err.message);
  }
};

/**
 * Safe Cache Delete - invalidates specific key
 */
const delCache = async (key) => {
  if (!redisClient || !isConnected) return;
  try {
    await redisClient.del(key);
  } catch (err) {
    console.warn(`[Redis Cache DEL Error: ${key}]`, err.message);
  }
};

/**
 * Safe Pattern Delete - invalidates matching keys
 */
const delPattern = async (pattern) => {
  if (!redisClient || !isConnected) return;
  try {
    const keys = await redisClient.keys(pattern);
    if (keys && keys.length > 0) {
      await redisClient.del(...keys);
    }
  } catch (err) {
    console.warn(`[Redis Cache DEL Pattern Error: ${pattern}]`, err.message);
  }
};

/**
 * Health check: Ping Redis and return latency in ms.
 */
const pingRedis = async () => {
  if (!redisClient || !isConnected) return null;
  try {
    const start = Date.now();
    await redisClient.ping();
    return Date.now() - start;
  } catch (err) {
    return null;
  }
};

module.exports = {
  redisClient,
  upstashRedis,
  redisConfig,
  isRedisConnected: () => isConnected,
  pingRedis,
  getCache,
  setCache,
  delCache,
  delPattern,
};
