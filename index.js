const express = require("express");
const path = require("path");
require("dotenv").config();

// Import Discord bot
const DiscordAttendanceBot = require('./discordBot');

// Import attendance logic functions
const { startSession, getActiveSession, recordSignIn } = require("./attendanceLogic");
const { updateSessionConfig, checkIfUserSignedIn, logAttendance } = require("./googleSheet");
const { calculateDistance } = require("./utils");

const app = express();
app.use(express.json());
app.use(express.static('public'));

// ==================== WEB ROUTES ====================

// Serve main interface (optional - for web access)
app.get("/", (req, res) => {
    res.send(`
        <html>
            <head>
                <title>Attendance Bot</title>
                <style>
                    body { 
                        font-family: Arial, sans-serif; 
                        background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
                        display: flex;
                        align-items: center;
                        justify-content: center;
                        height: 100vh;
                        margin: 0;
                        color: white;
                        text-align: center;
                    }
                    .container {
                        background: rgba(255,255,255,0.1);
                        padding: 40px;
                        border-radius: 20px;
                        backdrop-filter: blur(10px);
                    }
                    h1 { font-size: 48px; margin: 0; }
                    p { font-size: 20px; }
                </style>
            </head>
            <body>
                <div class="container">
                    <h1>🤖 Attendance Bot</h1>
                    <p>Discord Bot is Running!</p>
                    <p>Use Discord commands to interact</p>
                </div>
            </body>
        </html>
    `);
});

// Mobile sign-in page (opened from Discord)
app.get("/mobile-signin", (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'mobile-signin.html'));
});

// ==================== API ENDPOINTS ====================

// START SESSION ENDPOINT (can also be called via API)
app.post("/startSession", async (req, res) => {
    try {
        const { duration, lat, lng, radius } = req.body;

        if (!duration || !lat || !lng) {
            return res.status(400).json({ error: "Missing duration or location" });
        }

        const session = startSession(duration, lat, lng, radius || 100);
        await updateSessionConfig(lat, lng, new Date(session.startTime), new Date(session.endTime));

        return res.json({
            message: "Attendance session started",
            session: {
                startTime: new Date(session.startTime).toISOString(),
                endTime: new Date(session.endTime).toISOString(),
                location: { lat: session.classLat, lng: session.classLng },
                radius: session.radius
            }
        });
    } catch (error) {
        console.error("Error starting session:", error);
        return res.status(500).json({ error: "Failed to start session" });
    }
});

// SIGN IN ENDPOINT (called from mobile page)
app.post("/signIn", async (req, res) => {
    try {
        const { name, username, lat, lng } = req.body;

        if (!name || !username || !lat || !lng) {
            return res.status(400).json({ error: "Missing required fields: name, username, lat, lng" });
        }

        // Check if there's an active session
        const session = getActiveSession();
        if (!session) {
            return res.status(400).json({ 
                error: "No active session",
                message: "The attendance session hasn't started or has ended"
            });
        }

        // Check if user already signed in
        const alreadySignedIn = await checkIfUserSignedIn(username);
        if (alreadySignedIn) {
            return res.status(400).json({ 
                error: "Already signed in",
                message: "You have already signed in for this session"
            });
        }

        // Calculate distance from class location
        const distance = calculateDistance(lat, lng, session.classLat, session.classLng);

        // Check if user is within radius
        if (distance > session.radius) {
            return res.status(400).json({ 
                error: "Location out of range",
                message: `You are ${Math.round(distance)}m away. Must be within ${session.radius}m`,
                distance: Math.round(distance),
                requiredRadius: session.radius
            });
        }

        // Determine status based on time
        const now = Date.now();
        const isLate = now > session.startTime + (5 * 60 * 1000); // 5 minutes grace period
        const status = isLate ? "late" : "on-time";

        // Record sign-in in memory
        recordSignIn(name, status, lat, lng);

        // Log to Google Sheets
        const timestamp = new Date().toISOString();
        await logAttendance(name, username, timestamp, status, lat, lng);

        console.log(`✅ ${name} signed in - ${status} (${Math.round(distance)}m away)`);

        return res.json({
            message: "Sign-in successful",
            status: status,
            time: timestamp,
            distance: Math.round(distance)
        });

    } catch (error) {
        console.error("Error during sign-in:", error);
        return res.status(500).json({ error: "Failed to process sign-in" });
    }
});

// GET SESSION STATUS
app.get("/sessionStatus", (req, res) => {
    const session = getActiveSession();
    
    if (!session) {
        return res.json({
            active: false,
            message: "No active session"
        });
    }

    return res.json({
        active: true,
        startTime: new Date(session.startTime).toISOString(),
        endTime: new Date(session.endTime).toISOString(),
        location: { lat: session.classLat, lng: session.classLng },
        radius: session.radius,
        signIns: session.signIns.length
    });
});

// ==================== START SERVERS ====================

const PORT = process.env.PORT || 3978;

// Start Express server
app.listen(PORT, () => {
    console.log("\n🌐 ========================================");
    console.log("✅ Express Server Started!");
    console.log("========================================");
    console.log(`📡 Port: ${PORT}`);
    console.log(`🌐 Local: http://localhost:${PORT}`);
    if (process.env.PUBLIC_URL) {
        console.log(`🌍 Public: ${process.env.PUBLIC_URL}`);
    }
    console.log("\n📍 Available endpoints:");
    console.log("   GET  / - Server status");
    console.log("   GET  /mobile-signin - Mobile sign-in page");
    console.log("   POST /startSession - Start attendance session");
    console.log("   POST /signIn - Sign in to active session");
    console.log("   GET  /sessionStatus - Check session status");
    console.log("========================================\n");
});

// Start Discord bot
const discordBot = new DiscordAttendanceBot();
discordBot.start().then(() => {
    console.log("🤖 ========================================");
    console.log("✅ Discord Bot Started!");
    console.log("========================================");
    console.log("\n💡 Discord Bot Commands:");
    console.log("   /start [duration] [maps link] - Start session");
    console.log("   /signin - Sign in with location");
    console.log("   /status - Check session status");
    console.log("   /help - Show all commands");
    console.log("\n🔥 Bot is ready to receive Discord messages!");
    console.log("========================================\n");
}).catch(error => {
    console.error("\n❌ Failed to start Discord bot:", error);
    console.error("Make sure DISCORD_BOT_TOKEN is set in .env file\n");
});