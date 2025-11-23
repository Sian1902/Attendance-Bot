const { Client, GatewayIntentBits, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionsBitField } = require('discord.js');
const { startSession, getActiveSession } = require('./attendanceLogic');
const { updateSessionConfig } = require('./googleSheet');

class DiscordAttendanceBot {
    constructor() {
        this.client = new Client({
            intents: [
                GatewayIntentBits.Guilds,
                GatewayIntentBits.GuildMessages,
                GatewayIntentBits.MessageContent,
                GatewayIntentBits.GuildMembers
            ]
        });

        this.publicUrl = process.env.PUBLIC_URL || 'http://localhost:3978';
        
        // Define allowed roles (you can use role IDs or names)
        // Option 1: Use environment variable for role IDs (comma separated)
        this.allowedRoleIds = process.env.ALLOWED_ROLE_IDS ? 
            process.env.ALLOWED_ROLE_IDS.split(',').map(id => id.trim()) : [];
        
        // Option 2: Use role names (case insensitive)
        this.allowedRoleNames = process.env.ALLOWED_ROLE_NAMES ? 
            process.env.ALLOWED_ROLE_NAMES.split(',').map(name => name.trim().toLowerCase()) : 
            ['teacher', 'admin', 'instructor', 'moderator'];
        
        this.setupEventHandlers();
    }

    setupEventHandlers() {
        this.client.on('ready', () => {
            console.log(`\n🤖 Discord Bot logged in as ${this.client.user.tag}`);
            console.log(`✅ Bot is online and ready!`);
            console.log(`📊 Serving ${this.client.guilds.cache.size} server(s)`);
            console.log(`🎯 Allowed roles for /start: ${this.allowedRoleIds.length > 0 ? this.allowedRoleIds.join(', ') : this.allowedRoleNames.join(', ')}`);
            console.log(`🔒 Start command restricted to specific roles\n`);
        });

        this.client.on('messageCreate', async (message) => {
            // Ignore bot messages and DMs
            if (message.author.bot || !message.guild) return;

            const content = message.content.toLowerCase().trim();

            // Command routing
            if (content.startsWith('/start')) {
                await this.handleStartSession(message);
            } else if (content === '/signin' || content === '/sign-in') {
                await this.handleSignIn(message);
            } else if (content === '/session') {
                await this.handleStatus(message);
            } else if (content === '/help') {
                await this.handleHelp(message);
            } else if (content.startsWith('/')) {
                await this.handleHelp(message);
            }
        });

        this.client.on('error', (error) => {
            console.error('Discord client error:', error);
        });
    }

    // Check if user has permission to use start command
    hasStartPermission(member) {
        // Check if user has administrator permission
        if (member.permissions.has(PermissionsBitField.Flags.Administrator)) {
            return true;
        }

        // Check by role IDs (from environment variable)
        if (this.allowedRoleIds.length > 0) {
            const hasRoleById = member.roles.cache.some(role => 
                this.allowedRoleIds.includes(role.id)
            );
            if (hasRoleById) return true;
        }

        // Check by role names (from environment variable or default)
        const hasRoleByName = member.roles.cache.some(role => 
            this.allowedRoleNames.includes(role.name.toLowerCase())
        );

        return hasRoleByName;
    }

    // Get formatted list of allowed roles for error messages
    getAllowedRolesList(guild) {
        if (this.allowedRoleIds.length > 0) {
            const roles = this.allowedRoleIds.map(id => {
                const role = guild.roles.cache.get(id);
                return role ? role.name : `Unknown Role (${id})`;
            });
            return roles.join(', ');
        }
        return this.allowedRoleNames.map(name => name.charAt(0).toUpperCase() + name.slice(1)).join(', ');
    }

    async handleStartSession(message) {
        try {
            // Check if user has permission to start sessions
            if (!this.hasStartPermission(message.member)) {
                const embed = new EmbedBuilder()
                    .setColor('#FF0000')
                    .setTitle('❌ Permission Denied')
                    .setDescription('You do not have permission to start attendance sessions.\n\nThis command is restricted to specific roles only.')
                    .addFields(
                        { name: 'Allowed Roles', value: this.getAllowedRolesList(message.guild) || 'Not configured' }
                    )
                    .setFooter({ text: 'Contact server administrators for access' });

                const reply = await message.reply({ embeds: [embed] });
                
                // Delete error message after 15 seconds
                setTimeout(async () => {
                    try {
                        await reply.delete();
                    } catch (error) {
                        // Message might already be deleted
                    }
                }, 15000);
                
                return;
            }

            const parts = message.content.split(' ');

            if (parts.length < 3) {
                const embed = new EmbedBuilder()
                    .setColor('#FF0000')
                    .setTitle('❌ Invalid Command')
                    .setDescription('**Usage:**\n`/start [duration] [location]`\n\n**Examples:**\n`/start 60 https://maps.google.com/?q=30.0444,31.2357`\n`/start 90 30.0444 31.2357`');
                
                await message.reply({ embeds: [embed] });
                return;
            }

            const duration = parseInt(parts[1]);
            let lat, lng;

            // Check if location is a Google Maps link
            if (parts[2].startsWith('http')) {
                const coords = this.extractCoordinates(parts[2]);
                if (!coords) {
                    const embed = new EmbedBuilder()
                        .setColor('#FF0000')
                        .setTitle('❌ Invalid Link')
                        .setDescription('Could not extract coordinates from the Google Maps link.\n\nMake sure the link contains coordinates.');
                    
                    await message.reply({ embeds: [embed] });
                    return;
                }
                lat = coords.lat;
                lng = coords.lng;
            } else {
                // Manual coordinates
                lat = parseFloat(parts[2]);
                lng = parseFloat(parts[3]);
            }

            if (isNaN(duration) || isNaN(lat) || isNaN(lng)) {
                const embed = new EmbedBuilder()
                    .setColor('#FF0000')
                    .setTitle('❌ Invalid Parameters')
                    .setDescription('Please check your input and try again.');
                
                await message.reply({ embeds: [embed] });
                return;
            }

            // Start session
            const session = startSession(duration, lat, lng);
            await updateSessionConfig(lat, lng, new Date(session.startTime), new Date(session.endTime));

            // Create success embed
            const embed = new EmbedBuilder()
                .setColor('#00FF00')
                .setTitle('✅ Attendance Session Started!')
                .addFields(
                    { name: '⏱️ Duration', value: `${duration} minutes`, inline: true },
                    { name: '📏 Radius', value: `${session.radius} meters`, inline: true },
                    { name: '⏰ Ends At', value: new Date(session.endTime).toLocaleTimeString(), inline: true },
                    { name: '📍 Location', value: `${lat.toFixed(6)}, ${lng.toFixed(6)}` }
                )
                .setDescription('Students can now sign in using `/signin` command')
                .setFooter({ text: `Started by ${message.author.username}` })
                .setTimestamp();

            // Send mention message
            const mentionMessage = await message.channel.send(`@everyone 📢 **Attendance Session Started!** Please use \`/signin\` to mark your attendance.`);

            // Send the session embed (removed components since you removed buttons)
            const sessionMessage = await message.reply({ 
                embeds: [embed]
            });

            console.log(`✅ Session started by ${message.author.username} (${message.author.id}): ${duration}min at (${lat}, ${lng})`);

            // Delete the mention message after 30 seconds
            setTimeout(async () => {
                try {
                    await mentionMessage.delete();
                    console.log('🗑️ Deleted mention message');
                } catch (error) {
                    console.log('⚠️ Could not delete mention message (might be already deleted)');
                }
            }, 30000); // 30 seconds

        } catch (error) {
            console.error('Start session error:', error);
            
            const embed = new EmbedBuilder()
                .setColor('#FF0000')
                .setTitle('❌ Error')
                .setDescription(`Failed to start session: ${error.message}`);
            
            await message.reply({ embeds: [embed] });
        }
    }

    async handleSignIn(message) {
        try {
            const session = getActiveSession();

            if (!session) {
                const embed = new EmbedBuilder()
                    .setColor('#FF9900')
                    .setTitle('❌ No Active Session')
                    .setDescription('There is no attendance session currently running.\n\nPlease wait for your instructor to start one.');
                
                const reply = await message.reply({ embeds: [embed] });
                
                // Delete the error message after 15 seconds
                setTimeout(async () => {
                    try {
                        await reply.delete();
                    } catch (error) {
                        // Message might already be deleted
                    }
                }, 15000);
                
                return;
            }

            // Create sign-in URL with user info
            const signInUrl = `${this.publicUrl}/mobile-signin?user=${encodeURIComponent(message.author.username)}&id=${encodeURIComponent(message.author.id)}`;

            // Create button
            const row = new ActionRowBuilder()
                .addComponents(
                    new ButtonBuilder()
                        .setLabel('📍 Sign In with My Location')
                        .setStyle(ButtonStyle.Link)
                        .setURL(signInUrl)
                );

            // Create embed
            const embed = new EmbedBuilder()
                .setColor('#5865F2')
                .setTitle('📍 Location Verification Required')
                .setDescription('To sign in, click the button below to verify your location.')
                .addFields(
                    { name: '⏰ Session Ends', value: new Date(session.endTime).toLocaleTimeString(), inline: true },
                    { name: '📏 Required Proximity', value: `${session.radius} meters`, inline: true }
                )
                .setFooter({ text: 'Your location will be verified automatically' })
                .setTimestamp();

            const reply = await message.reply({ 
                embeds: [embed], 
                components: [row] 
            });

            // Delete the sign-in message after 2 minutes (120 seconds)
            setTimeout(async () => {
                try {
                    await reply.delete();
                    console.log(`🗑️ Deleted sign-in message for ${message.author.username}`);
                } catch (error) {
                    console.log('⚠️ Could not delete sign-in message (might be already deleted)');
                }
            }, 120000); // 2 minutes

        } catch (error) {
            console.error('Sign in error:', error);
            
            const embed = new EmbedBuilder()
                .setColor('#FF0000')
                .setTitle('❌ Error')
                .setDescription(`Failed to process sign-in: ${error.message}`);
            
            const reply = await message.reply({ embeds: [embed] });
            
            // Delete error message after 15 seconds
            setTimeout(async () => {
                try {
                    await reply.delete();
                } catch (error) {
                    // Message might already be deleted
                }
            }, 15000);
        }
    }

    async handleStatus(message) {
        const session = getActiveSession();

        if (!session) {
            const embed = new EmbedBuilder()
                .setColor('#FF9900')
                .setTitle('❌ No Active Session')
                .setDescription('There is no attendance session currently running.');
            
            const reply = await message.reply({ embeds: [embed] });
            
            // Delete status message after 30 seconds
            setTimeout(async () => {
                try {
                    await reply.delete();
                } catch (error) {
                    // Message might already be deleted
                }
            }, 30000);
            
            return;
        }

        const now = Date.now();
        const remaining = Math.floor((session.endTime - now) / 1000 / 60);

        const embed = new EmbedBuilder()
            .setColor('#00FF00')
            .setTitle('📊 Session Status')
            .addFields(
                { name: '✅ Status', value: 'Active', inline: true },
                { name: '⏰ Ends At', value: new Date(session.endTime).toLocaleTimeString(), inline: true },
                { name: '⏱️ Time Left', value: `${remaining} minutes`, inline: true },
                { name: '📏 Radius', value: `${session.radius} meters`, inline: true },
                { name: '📍 Location', value: `${session.classLat.toFixed(6)}, ${session.classLng.toFixed(6)}` }
            )
            .setFooter({ text: 'Use /signin to mark your attendance' })
            .setTimestamp();

        // Add button
        const row = new ActionRowBuilder()
            .addComponents(
                new ButtonBuilder()
                    .setLabel('📍 Sign In Now')
                    .setStyle(ButtonStyle.Link)
                    .setURL(`${this.publicUrl}/mobile-signin?user=${encodeURIComponent(message.author.username)}&id=${encodeURIComponent(message.author.id)}`)
            );

        const reply = await message.reply({ 
            embeds: [embed], 
            components: [row] 
        });

        // Delete status message after 2 minutes
        setTimeout(async () => {
            try {
                await reply.delete();
            } catch (error) {
                // Message might already be deleted
            }
        }, 120000);
    }

    extractCoordinates(link) {
        // Pattern 1: ?q=lat,lng
        let match = link.match(/[?&]q=(-?\d+\.?\d*),(-?\d+\.?\d*)/);
        if (match) return { lat: parseFloat(match[1]), lng: parseFloat(match[2]) };

        // Pattern 2: @lat,lng
        match = link.match(/@(-?\d+\.?\d*),(-?\d+\.?\d*)/);
        if (match) return { lat: parseFloat(match[1]), lng: parseFloat(match[2]) };

        // Pattern 3: /place/name/@lat,lng
        match = link.match(/place\/[^/]+\/@(-?\d+\.?\d*),(-?\d+\.?\d*)/);
        if (match) return { lat: parseFloat(match[1]), lng: parseFloat(match[2]) };

        return null;
    }

    async start() {
        try {
            await this.client.login(process.env.DISCORD_BOT_TOKEN);
        } catch (error) {
            console.error('❌ Failed to login to Discord:', error);
            throw error;
        }
    }
}

module.exports = DiscordAttendanceBot;