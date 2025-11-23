const { google } = require('googleapis');
const fs = require('fs');


const auth = new google.auth.GoogleAuth({
    keyFile: 'credentials.json',
    scopes: ['https://www.googleapis.com/auth/spreadsheets']
});

const SPREADSHEET_ID = "1BIAuYoTCuutEE533pXO3oaQO6sHLB2KI-Lf2FzcS8bg";

async function getClient() {
    return await auth.getClient();
}


async function updateSessionConfig(lat, lng, start, end) {
    const client = await getClient();
    const sheets = google.sheets({ version: 'v4', auth: client });

    const values = [[lat, lng, start.toISOString(), end.toISOString()]];

    await sheets.spreadsheets.values.update({
        spreadsheetId: SPREADSHEET_ID,
        range: "SessionConfig!A2:D2",
        valueInputOption: "RAW",
        resource: { values }
    });

    return true;
}


async function getSessionConfig() {
    const client = await getClient();
    const sheets = google.sheets({ version: 'v4', auth: client });

    const response = await sheets.spreadsheets.values.get({
        spreadsheetId: SPREADSHEET_ID,
        range: "SessionConfig!A2:D2"
    });

    const row = response.data.values?.[0];
    if (!row) return null;

    return {
        lat: parseFloat(row[0]),
        lng: parseFloat(row[1]),
        startTime: new Date(row[2]),
        endTime: new Date(row[3])
    };
}


async function checkIfUserSignedIn(username) {
    const client = await getClient();
    const sheets = google.sheets({ version: 'v4', auth: client });

    const response = await sheets.spreadsheets.values.get({
        spreadsheetId: SPREADSHEET_ID,
        range: "Attendance!A2:F999"
    });

    const rows = response.data.values || [];

    return rows.some(row => row[1] === username);
}


async function logAttendance(name, username, timestamp, status, lat, lng) {
    const client = await getClient();
    const sheets = google.sheets({ version: 'v4', auth: client });

    const values = [[name, username, timestamp, status, lat, lng]];

    await sheets.spreadsheets.values.append({
        spreadsheetId: SPREADSHEET_ID,
        range: "Attendance!A:F",
        valueInputOption: "RAW",
        resource: { values }
    });

    return true;
}

module.exports = {
    updateSessionConfig,
    getSessionConfig,
    checkIfUserSignedIn,
    logAttendance
};
