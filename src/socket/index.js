const { Server } = require("socket.io");
const jwt = require("jsonwebtoken");
const cookie = require("cookie");
const Redis = require("ioredis");
const { createAdapter } = require("@socket.io/redis-adapter");
const { ProjectModel } = require("../models");
const ChatMessage = require("../models/Chat/Message.model");

let ioInstance = null;

// Track online users in project rooms: Map<projectId, Set<userId>>
const projectPresence = new Map();

function initSocket(httpServer) {
  const io = new Server(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        if (
          origin.startsWith("http://localhost:") ||
          origin.startsWith("http://127.0.0.1:") ||
          origin.includes("vercel.app")
        ) {
          return callback(null, true);
        }
        return callback(null, true);
      },
      credentials: true,
    },
    transports: ["websocket", "polling"],
  });

  // ── Redis Pub/Sub Adapter Setup (with Resilient In-Memory Fallback) ──
  try {
    const { redisConfig } = require("../config/redis");
    if (redisConfig && (process.env.ENABLE_REDIS === "true" || process.env.REDIS_HOST)) {
      const pubClient = new Redis(redisConfig);
      const subClient = pubClient.duplicate();

      pubClient.on("connect", () => {
        console.log("✅ Socket.IO: Connected to Redis Pub/Sub");
        io.adapter(createAdapter(pubClient, subClient));
      });

      pubClient.on("error", (err) => {
        console.warn("⚠️ Redis unavailable for Socket.IO adapter, falling back to in-memory:", err.message);
      });
      subClient.on("error", () => {});
    } else {
      console.log("ℹ️ No REDIS_HOST configured; using in-memory Socket.IO pub/sub adapter.");
    }
  } catch (e) {
    console.warn("⚠️ Redis adapter init failed, using in-memory adapter:", e.message);
  }

  // ── Socket Authentication Middleware ──
  io.use(async (socket, next) => {
    try {
      let token = socket.handshake.auth?.token;

      if (!token && socket.handshake.headers.cookie) {
        const parsedCookies = cookie.parse(socket.handshake.headers.cookie);
        token = parsedCookies.token;
      }

      if (!token && socket.handshake.headers.authorization) {
        const authHeader = socket.handshake.headers.authorization;
        if (authHeader.startsWith("Bearer ")) {
          token = authHeader.split(" ")[1];
        }
      }

      if (!token) {
        return next(new Error("Authentication required for WebSocket connection"));
      }

      const decoded = jwt.verify(token, process.env.JWT_SECRET || "JUSTFAI");
      const userId = decoded.id || decoded._id;

      if (!userId) {
        return next(new Error("Invalid token payload"));
      }

      socket.user = {
        id: String(userId),
        email: decoded.email,
        name: decoded.fullName || decoded.name || decoded.displayName || (decoded.email ? decoded.email.split("@")[0] : "User"),
        role: decoded.role || (decoded.companyName ? "client" : "freelancer"),
      };

      next();
    } catch (err) {
      return next(new Error("Unauthorized: " + (err.message || "Invalid token")));
    }
  });

  // ── Socket Connection & Project Room Handling ──
  io.on("connection", (socket) => {
    const userId = socket.user.id;
    console.log(`🔌 Socket connected: ${userId} (${socket.user.name})`);

    // ── Join Project Room with Strict Authorization ──
    socket.on("join_project", async ({ projectId }, callback) => {
      try {
        if (!projectId) {
          if (callback) callback({ error: "projectId is required" });
          return;
        }

        const project = await ProjectModel.findById(projectId);
        if (!project) {
          if (callback) callback({ error: "Project not found" });
          return;
        }

        const isClient = project.clientId && project.clientId.toString() === userId;
        const isFreelancer = project.hiredFreelancerId && project.hiredFreelancerId.toString() === userId;

        if (!isClient && !isFreelancer) {
          console.warn(`⛔ Unauthorized room join attempt by user ${userId} for project ${projectId}`);
          if (callback) callback({ error: "Unauthorized: You are not a member of this project workspace" });
          return;
        }

        const roomName = `project:${projectId}`;
        socket.join(roomName);

        // Update presence
        if (!projectPresence.has(projectId)) {
          projectPresence.set(projectId, new Set());
        }
        projectPresence.get(projectId).add(userId);

        const onlineUserIds = Array.from(projectPresence.get(projectId));

        // Broadcast presence
        io.to(roomName).emit("presence:update", {
          projectId,
          onlineUsers: onlineUserIds,
        });

        // Mark unread messages delivered for this participant
        await ChatMessage.updateMany(
          { projectId, senderId: { $ne: userId }, status: "sent" },
          { $set: { status: "delivered" } }
        );
        io.to(roomName).emit("messages:delivered", { projectId, recipientId: userId });

        if (callback) callback({ success: true, onlineUsers: onlineUserIds });
      } catch (err) {
        console.error("Error joining project room:", err);
        if (callback) callback({ error: "Failed to join project room" });
      }
    });

    // ── Leave Project Room ──
    socket.on("leave_project", ({ projectId }) => {
      if (!projectId) return;
      const roomName = `project:${projectId}`;
      socket.leave(roomName);

      if (projectPresence.has(projectId)) {
        projectPresence.get(projectId).delete(userId);
        io.to(roomName).emit("presence:update", {
          projectId,
          onlineUsers: Array.from(projectPresence.get(projectId)),
        });
      }
    });

    // ── Send Message ──
    socket.on("send_message", async ({ projectId, content, attachments = [] }, callback) => {
      try {
        if (!projectId || !content || !content.trim()) {
          if (callback) callback({ error: "Project ID and message content are required" });
          return;
        }

        // Validate membership
        const project = await ProjectModel.findById(projectId);
        if (!project) {
          if (callback) callback({ error: "Project not found" });
          return;
        }

        const isClient = project.clientId && project.clientId.toString() === userId;
        const isFreelancer = project.hiredFreelancerId && project.hiredFreelancerId.toString() === userId;

        if (!isClient && !isFreelancer) {
          if (callback) callback({ error: "Unauthorized to send messages in this project" });
          return;
        }

        // Determine counterparty presence
        const roomName = `project:${projectId}`;
        const onlineInRoom = projectPresence.get(projectId) || new Set();
        const otherMemberOnline = Array.from(onlineInRoom).some((id) => id !== userId);

        const newMsg = await ChatMessage.create({
          projectId,
          senderId: userId,
          senderRole: isClient ? "client" : "freelancer",
          senderName: socket.user.name,
          senderAvatar: "",
          content: content.trim(),
          attachments,
          status: otherMemberOnline ? "delivered" : "sent",
          readBy: [{ userId, readAt: new Date() }],
        });

        // Broadcast to all connected sockets in project room
        io.to(roomName).emit("message:new", newMsg);

        if (callback) callback({ success: true, message: newMsg });
      } catch (err) {
        console.error("Error sending socket message:", err);
        if (callback) callback({ error: "Failed to send message" });
      }
    });

    // ── Typing Indicators ──
    socket.on("typing:start", ({ projectId }) => {
      if (!projectId) return;
      socket.to(`project:${projectId}`).emit("typing:start", {
        projectId,
        userId,
        userName: socket.user.name,
      });
    });

    socket.on("typing:stop", ({ projectId }) => {
      if (!projectId) return;
      socket.to(`project:${projectId}`).emit("typing:stop", {
        projectId,
        userId,
      });
    });

    // ── Read Receipts ──
    socket.on("mark_read", async ({ projectId }, callback) => {
      try {
        if (!projectId) return;
        await ChatMessage.updateMany(
          {
            projectId,
            senderId: { $ne: userId },
            status: { $ne: "read" },
          },
          {
            $set: { status: "read" },
            $addToSet: { readBy: { userId, readAt: new Date() } },
          }
        );

        socket.to(`project:${projectId}`).emit("messages:read", {
          projectId,
          readByUserId: userId,
        });

        if (callback) callback({ success: true });
      } catch (err) {
        console.error("Error marking messages as read:", err);
      }
    });

    // ── Disconnect ──
    socket.on("disconnect", () => {
      // Remove user from all tracked project rooms
      for (const [pId, set] of projectPresence.entries()) {
        if (set.has(userId)) {
          set.delete(userId);
          io.to(`project:${pId}`).emit("presence:update", {
            projectId: pId,
            onlineUsers: Array.from(set),
          });
        }
      }
      console.log(`🔌 Socket disconnected: ${userId}`);
    });
  });

  ioInstance = io;
  return io;
}

function getIO() {
  return ioInstance;
}

module.exports = {
  initSocket,
  getIO,
};
