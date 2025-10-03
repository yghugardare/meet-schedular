import express from "express";
import cors from "cors";
import dotenv from "dotenv";
// import session from "express-session";
import { google } from "googleapis";
import { createClient } from "redis";
import session from "express-session";
import { RedisStore } from "connect-redis";

import { PrismaClient } from "./generated/prisma/index.js";

dotenv.config();

const app = express();
export const prisma = new PrismaClient();
// const RedisStore = createStore(session);

const redisClient = createClient({
  url: process.env.REDIS_URL || "redis://127.0.0.1:6379",
});
const sessionStore = new RedisStore({ client: redisClient });
redisClient.on("error", (err) => console.error("Redis Client Error", err));
// await redisClient.connect();

app.use(
  cors({
    origin: process.env.FRONTEND_URL,
    credentials: true,
  })
);
// session to store user info
app.use(
  session({
    store: sessionStore,
    secret: process.env.SESSION_SECRET || "default-secret",
    resave: false,
    saveUninitialized: true,
    cookie: {
      secure: false,
      httpOnly: true,
      maxAge: 365 * 24 * 60 * 60 * 1000,
    },
  })
);

app.use(express.json());

const oauth2Client = new google.auth.OAuth2(
  process.env.GOOGLE_CLIENT_ID,
  process.env.GOOGLE_CLIENT_SECRET,
  process.env.GOOGLE_REDIRECT_URI
);

const calendar = google.calendar({ version: "v3", auth: oauth2Client });

const scopes = [
  "https://www.googleapis.com/auth/calendar",
  "https://www.googleapis.com/auth/userinfo.email",
  "https://www.googleapis.com/auth/userinfo.profile",
];


const parseTimeSlot = (timeSlot, date) => {
  try {
    const { from, to } = timeSlot;

    // Validate input format
    if (!from || !to) {
      throw new Error("Both from and to times are required");
    }

    // Validate time format (HH:MM)
    const timeRegex = /^([01]?[0-9]|2[0-3]):[0-5][0-9]$/;
    if (!timeRegex.test(from) || !timeRegex.test(to)) {
      throw new Error("Invalid time format. Use HH:MM format");
    }

    // Create ISO datetime strings
    const startDateTime = new Date(`${date}T${from}:00.000Z`);
    const endDateTime = new Date(`${date}T${to}:00.000Z`);

    // Validate time range
    if (startDateTime >= endDateTime) {
      throw new Error("End time must be after start time");
    }

    return {
      start: startDateTime.toISOString(),
      end: endDateTime.toISOString(),
    };
  } catch (error) {
    throw new Error(`Time slot parsing error: ${error.message}`);
  }
};

const checkCalendarConflicts = async (
  userEmail,
  startTime,
  endTime,
  accessToken
) => {
  try {
    oauth2Client.setCredentials({
      access_token: accessToken,
    });
    const response = await calendar.freebusy.query({
      requestBody: {
        timeMin: startTime,
        timeMax: endTime,
        timeZone: "Asia/Kolkata",
        items: [
          {
            id: userEmail,
          },
        ],
      },
    });
    const userCalendar = response.data.calendars[userEmail];
    if (!userCalendar) {
      throw new Error("User calendar not found");
    }
    const busyPeriods = userCalendar.busy || [];
    if (busyPeriods.length > 0) {
      throw new Error("Time slot is already booked");
    }
    const hasConflict = busyPeriods.length > 0;
    if (hasConflict) {
      console.log("   ⚠️ Busy periods:");
      busyPeriods.forEach((period, index) => {
        console.log(`     ${index + 1}. ${period.start} to ${period.end}`);
      });
    }
    return {
      hasConflict,
      busyPeriods,
      requestedSlot: { start: startTime, end: endTime },
      //   timezone,
      checkedCalendars: [userEmail],
    };
  } catch (error) {
    if (error.code === 401) {
      throw new Error("Authentication failed - invalid access token");
    } else if (error.code === 403) {
      throw new Error("Permission denied - calendar access required");
    } else if (error.code === 400) {
      throw new Error("Invalid request parameters for FreeBusy query");
    }
    console.log(error.message);
    throw new Error(
      `Cannot schedule for this date and slot as you already have another meet`
    );
  }
};

const createCalendarEvent = async (title, startTime, endTime, accessToken) => {
  try {
    // ✅ Step 1: Set OAuth credentials
    oauth2Client.setCredentials({ access_token: accessToken });

    // ✅ Step 2: Define event structure
    const eventData = {
      summary: title,
      description: "Meeting created via Meeting Scheduler App",

      // ✅ Use IST timezone
      start: {
        dateTime: startTime, // e.g. "2025-10-15T14:00:00"
        timeZone: "Asia/Kolkata", // Explicit IST timezone
      },
      end: {
        dateTime: endTime, // e.g. "2025-10-15T15:00:00"
        timeZone: "Asia/Kolkata",
      },

      // ✅ Google Meet integration
      conferenceData: {
        createRequest: {
          requestId: `meet-${Date.now()}-${Math.random()}`,
          conferenceSolutionKey: { type: "hangoutsMeet" },
        },
      },

      attendees: [
        // { email: 'participant@example.com' }
      ],
      reminders: {
        useDefault: false,
        overrides: [
          // Popup reminders: 15 min and 2 min before event
          { method: "popup", minutes: 15 },
          { method: "popup", minutes: 2 },

          // Email reminders: 24 hours and 1 hour before event
          { method: "email", minutes: 1440 }, // 24 hours = 1440 minutes
          { method: "email", minutes: 60 }, // 1 hour = 60 minutes
        ],
      },
      visibility: "default",
      status: "confirmed",
    };

    // ✅ Step 3: Create event
    const response = await calendar.events.insert({
      calendarId: "primary",
      resource: eventData,
      conferenceDataVersion: 1,
      sendUpdates: "all",
    });

    const createdEvent = response.data;

    console.log("✅ Event created successfully:");
    console.log(`- Event ID: ${createdEvent.id}`);
    console.log(`- Title: ${createdEvent.summary}`);
    console.log(`- Start: ${createdEvent.start.dateTime}`);
    console.log(`- End: ${createdEvent.end.dateTime}`);
    console.log(
      `- Meet Link: ${createdEvent.conferenceData?.entryPoints?.[0]?.uri}`
    );

    return createdEvent;
  } catch (error) {
    console.error("Error creating calendar event:", error);

    if (error.code === 401) throw new Error("Invalid or expired access token");
    if (error.code === 403) throw new Error("Calendar write access denied");
    if (error.code === 400) throw new Error("Invalid event data provided");

    throw new Error("Failed to create calendar event");
  }
};

// middleware to refresh access token
const refreshAccessToken = async (req, res, next) => {
  if (!req.session.tokens) {
    return next();
  }

  if (isAccessTokenExpired(req.session.tokens)) {
    try {
      const userRecord = await prisma.user.findUnique({
        where: {
          googleId: req.session.user.id,
        },
        select: {
          refreshToken: true,
        },
      });
      const permanentRefreshToken = userRecord.refreshToken;
      if (!permanentRefreshToken) {
        // No refresh token means user needs to re-authenticate
        req.session.destroy(() =>
          res
            .status(401)
            .json({ error: "Session expired. No permanent token found." })
        );
        return;
      }
      // 2. Use the refresh token to get a new access token
      oauth2Client.setCredentials({ refresh_token: permanentRefreshToken });
      const { credentials } = await oauth2Client.refreshAccessToken();

      // 3. Update the session with the new access token and expiry
      req.session.tokens = {
        ...req.session.tokens, // Keep the old refresh token
        access_token: credentials.access_token,
        expiry_date: credentials.expiry_date,
        // If Google issues a new refresh token (rarely), store it permanently.
        refresh_token: credentials.refresh_token ?? permanentRefreshToken,
      };
      // 4. If refresh token was issued, add it
      if (credentials.refresh_token) {
        await prisma.user.update({
          where: {
            googleId: req.session.user.id,
          },
          data: {
            refreshToken: credentials.refresh_token,
          },
        });
      }
      console.log(
        `✅ Access Token Refreshed for user ${req.session.user.email}`
      );
    } catch (error) {
      console.error("❌ Token refresh failed:", error.message);
      // Refresh failed (token might be revoked). Force re-login.
      req.session.destroy(() =>
        res
          .status(401)
          .json({ error: "Authentication failed. Please re-login." })
      );
      return;
    }
  }

  next();
};
const isAccessTokenExpired = (tokens) => {
  if (!tokens || !tokens.expiry_date) return true;
  // 5 min buffer
  const fiveMinutesInMs = 5 * 60 * 1000;

  return tokens.expiry_date - fiveMinutesInMs < Date.now();
};

const requireAuth = (req, res, next) => {
  if (!req.session.user || !req.session.tokens?.access_token) {
    return res.status(401).json({
      message: "Unauthorized",
    });
  }
  next();
};

app.get("/auth/google", (req, res) => {
  const authUrl = oauth2Client.generateAuthUrl({
    access_type: "offline",
    scope: scopes,
    prompt: "consent",
  });
  res.json({ authUrl });
});

app.get("/auth/google/callback", async (req, res) => {
  const { code } = req.query;
  try {
    const { tokens } = await oauth2Client.getToken(code);
    oauth2Client.setCredentials(tokens);
    const oauth2 = google.oauth2({ version: "v2", auth: oauth2Client });
    const { data: userInfo } = await oauth2.userinfo.get();

    const user = await prisma.user.upsert({
      where: {
        googleId: userInfo.id,
      },
      update: {
        name: userInfo.name,
        email: userInfo.email,
        picture: userInfo.picture,
        // refresh token sent on first login
        refreshToken: tokens.refresh_token ?? undefined,
      },
      create: {
        googleId: userInfo.id,
        email: userInfo.email,
        name: userInfo.name,
        picture: userInfo.picture,
        refreshToken: tokens.refresh_token,
      },
    });
    req.session.user = {
      id: user.googleId,
      name: user.name,
      email: user.email,
      picture: user.picture,
    };
    req.session.tokens = tokens;
    console.log(tokens.expiry_date);
    res.redirect(`${process.env.FRONTEND_URL}?auth=success`);
  } catch (error) {
    console.error("OAuth callback error:", error);
    res.redirect(`${process.env.FRONTEND_URL}?auth=error`);
  }
});


app.get("/auth/user", refreshAccessToken, (req, res) => {
  if (!req.session.user) {
    return res.status(401).json({ error: "Not authenticated" });
  }

  res.status(200).json({
    user: req.session.user,
    isAuthenticated: true,
  });
});

app.post("/auth/logout", (req, res) => {
  req.session.destroy((err) => {
    if (err) {
      return res.status(500).json({ error: "Logout failed" });
    }

    res.clearCookie("connect.sid", {
      httpOnly: true,
      secure: false, // true in production with HTTPS
      sameSite: "lax", // match how the cookie was set
    });

    res.json({ message: "Logged out successfully" });
  });
});

app.post(
  "/api/schedule-meeting",
  refreshAccessToken,
  requireAuth,
  async (req, res) => {
    try {
      const { title, date, timeSlot } = req.body;

      // Validate request body
      if (!title || !date || !timeSlot) {
        return res.status(400).json({
          message: "Missing required fields: title, date, timeSlot",
        });
      }

      if (!timeSlot.from || !timeSlot.to) {
        return res.status(400).json({
          message: "TimeSlot must include both from and to fields",
        });
      }

      const userEmail = req.session.user.email;
      const accessToken = req.session.tokens.access_token;

      // ✅ Parse new timeSlot format
      const { start: startTime, end: endTime } = parseTimeSlot(timeSlot, date);

      // Check calendar conflicts
      const { hasConflict } = await checkCalendarConflicts(
        userEmail,
        startTime,
        endTime,
        accessToken
      );

      if (hasConflict) {
        return res.status(409).json({
          message:
            "Cannot schedule for this date and slot as you already have another meet",
        });
      }

      // Create calendar event with Google Meet
      const createdEvent = await createCalendarEvent(
        title,
        startTime,
        endTime,
        accessToken
      );

      // ✅ Enhanced success response
      res.status(200).json({
        message: "Meeting scheduled for given date and slot",
        event: {
          id: createdEvent.id,
          title: createdEvent.summary,
          date: date,
          timeSlot: {
            from: timeSlot.from,
            to: timeSlot.to,
          },
          startTime: createdEvent.start.dateTime,
          endTime: createdEvent.end.dateTime,
          meetLink:
            createdEvent.conferenceData?.entryPoints?.[0]?.uri ||
            "Meet link generating...",
          calendarLink: createdEvent.htmlLink,
        },
      });
    } catch (error) {
      console.error("Error scheduling meeting:", error);
      res.status(500).json({
        message: error.message || "Internal server error",
      });
    }
  }
);

app.get("/", (req, res) => {
  res.json({ message: "Hello World!" });
});

// Startup logic
async function startServer() {
  try {
    // 1. Connect to PostgreSQL
    await prisma.$connect();
    console.log("✅ PostgreSQL connected");

    // 2. Connect to Redis (ONLY ONCE)
    await redisClient.connect();
    console.log("✅ Redis connected");

    // 3. Start server
    const PORT = process.env.PORT || 3000;
    app.listen(PORT, () => {
      console.log(`🚀 Server running at http://localhost:${PORT}`);
    });
  } catch (err) {
    console.error("❌ Startup error:", err);
    await prisma.$disconnect();
    await redisClient.quit();
    process.exit(1);
  }
}

// Handle graceful shutdown
process.on("SIGINT", async () => {
  console.log("\n🛑 Shutting down gracefully...");
  await prisma.$disconnect();
  await redisClient.quit();
  process.exit(0);
});

startServer();
