let activeSession = null;

// Start a new attendance session
function startSession(durationMinutes, classLat, classLng, radius = 100) {
    const now = Date.now();
    const endTime = now + durationMinutes * 60 * 1000;

    activeSession = {
        startTime: now,
        endTime,
        classLat,
        classLng,
        radius,
        signIns: [] // to prevent duplicate sign-ins
    };

    console.log(`✅ Session started: ${durationMinutes} min, Location: (${classLat}, ${classLng}), Radius: ${radius}m`);
    
    return activeSession;
}

// Check if there's an active session
function getActiveSession() {
    if (!activeSession) return null;

    const now = Date.now();
    if (now > activeSession.endTime) {
        console.log("⏰ Session expired");
        activeSession = null; // session expired
        return null;
    }

    return activeSession;
}

// Record a sign-in
function recordSignIn(name, status, lat, lng) {
    if (!activeSession) {
        throw new Error("No active session");
    }

    activeSession.signIns.push({
        name,
        status,
        time: new Date().toISOString(),
        lat,
        lng
    });

    console.log(`📝 Sign-in recorded: ${name} - ${status}`);
}

// Clear the active session (useful for testing)
function clearSession() {
    activeSession = null;
    console.log("🧹 Session cleared");
}

module.exports = {
    startSession,
    getActiveSession,
    recordSignIn,
    clearSession
};