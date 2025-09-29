import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import session from "express-session";
import { google } from "googleapis";

dotenv.config();

const app = express();

app.use(
  cors({
    origin: process.env.FRONTEND_URL,
    credentials: true,
  })
);
// session to store user info
app.use(
  session({
    secret: process.env.SESSION_SECRET || "default-secret",
    resave: false,
    saveUninitialized: true,
    cookie: {
      secure: false,
      httpOnly: true,
      maxAge: 24 * 60 * 60 * 1000,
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
  //   "https://www.googleapis.com/auth/calendar.freebusy",
  //   "https://www.googleapis.com/auth/calendar.events.readonly",
  //   "https://www.googleapis.com/auth/calendar.events.public.readonly",
  //   "https://www.googleapis.com/auth/calendar.events.settings.readonly",
  //   "https://www.googleapis.com/auth/calendar.app.created",
  //   "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
];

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
    req.session.user = {
      id: userInfo.id,
      name: userInfo.name,
      email: userInfo.email,
      picture: userInfo.picture,
    };
    req.session.tokens = tokens;
    res.redirect(`${process.env.FRONTEND_URL}?auth=success`);
  } catch (error) {
    console.error("OAuth callback error:", error);
    res.redirect(`${process.env.FRONTEND_URL}?auth=error`);
  }
});

app.get("/auth/user", (req, res) => {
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

const requireAuth = (req, res, next) => {
  if (!req.session.user) {
    return res.status(401).json({
      message: "Unauthorized",
    });
  }
  next();
};
app.post("/api/schedule-meeting", requireAuth, async (req, res) => {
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
});

app.get("/", (req, res) => {
  res.json({ message: "Hello World!" });
});

app.listen(3000, () => {
  console.log("Server started on port 3000");
});
