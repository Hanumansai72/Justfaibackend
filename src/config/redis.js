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

const redisConfig = {
  host: process.env.REDIS_HOST || "127.0.0.1",
  port: parseInt(process.env.REDIS_PORT, 10) || 6379,
  password: process.env.REDIS_PASSWORD || undefined,
  tls: process.env.REDIS_TLS === "true" ? {} : undefined,
  username: process.env.REDIS_USERNAME || undefined,
  maxRetriesPerRequest: 1,
  enableReadyCheck: true,
  enableOfflineQueue: false,
  connectTimeout: 5000,
  commandTimeout: 3000,
  retryStrategy(times) {
    const delay = Math.min(100 * 2 ** Math.min(times, 6), 10000) + Math.floor(Math.random()*100);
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
let readinessWait;

const shouldConnect = process.env.ENABLE_REDIS === "true" || !!process.env.REDIS_HOST || !!process.env.REDIS_URL;

if (shouldConnect) {
  try {
    redisClient = process.env.REDIS_URL ? new Redis(process.env.REDIS_URL,redisConfig) : new Redis(redisConfig);

    redisClient.on("connect", () => {
      isConnected = false;
    });

    redisClient.on("ready", () => {
      isConnected = true;
      console.log("[Redis] Ready");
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
    let cursor='0';
    do {
      const result=await redisClient.scan(cursor,'MATCH',pattern,'COUNT',100);
      cursor=result[0];if(result[1].length)await redisClient.del(...result[1]);
    } while(cursor!=='0' && isConnected);
  } catch (err) {
    console.warn(`[Redis Cache DEL Pattern Error: ${pattern}]`, err.message);
  }
};

/**
 * Health check: Ping Redis and return latency in ms.
 */
function waitForRedis() {
  if (!redisClient || isConnected) return Promise.resolve(isConnected);
  if (!readinessWait) {
    readinessWait = new Promise(resolve => {
      const finish = () => {
        clearTimeout(timer);
        redisClient.removeListener('ready', finish);
        resolve(isConnected);
      };
      const timer = setTimeout(finish, 2000);
      redisClient.once('ready', finish);
    }).finally(() => { readinessWait = undefined; });
  }
  return readinessWait;
}

const pingRedis = async () => {
  if (!(await waitForRedis())) return null;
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
  redisConfig,
  isRedisConnected: () => isConnected,
  waitForRedis,
  pingRedis,
  getCache,
  setCache,
  delCache,
  delPattern,
};
