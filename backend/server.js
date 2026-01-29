// ======================
// AVIATOR GAME BACKEND
// Optimized for FREE hosting (Render, Railway, etc.)
// ======================

const express = require('express');
const cors = require('cors');
const crypto = require('crypto');

const app = express();

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// Game Configuration
const CONFIG = {
    HOUSE_EDGE: 0.12,      // 12% house edge
    MIN_BET: 10,           // 10 KES minimum
    MAX_BET: 3000,         // 3000 KES maximum
    STARTING_BALANCE: 10000, // Demo balance
    ADMIN_TOKEN: process.env.ADMIN_TOKEN || 'admin123', // CHANGE THIS!
    SERVER_SEED: process.env.SERVER_SEED || crypto.randomBytes(32).toString('hex')
};

// Game State (in-memory for free tier)
let gameState = {
    bankroll: 5000000,                     // 5M KES bankroll
    currentRound: null,                     // Active game round
    activeBets: [],                         // Current bets
    sessions: new Map(),                    // Player sessions
    gameHistory: [],                        // Past rounds
    houseProfit: 0,                         // Today's profit
    totalBets: 0,                           // Total bets placed
    isGameActive: true                      // Game status
};

// ======================
// PROVABLY FAIR SYSTEM
// ======================

class ProvablyFairGame {
    constructor() {
        this.serverSeed = CONFIG.SERVER_SEED;
        this.clientSeed = `client-${Date.now()}`;
        this.nonce = 0;
    }

    generateCrashPoint() {
        // Increment nonce for each generation
        this.nonce++;
        
        // Create seed string
        const seedString = `${this.clientSeed}:${this.nonce}:${Date.now()}`;
        
        // Generate HMAC-SHA256 hash
        const hmac = crypto.createHmac('sha256', this.serverSeed);
        hmac.update(seedString);
        const hash = hmac.digest('hex');
        
        // Convert first 8 chars to random number (0-4294967295)
        const hexString = hash.substring(0, 8);
        const randomInt = parseInt(hexString, 16);
        const randomFloat = randomInt / 4294967295;
        
        // Apply house edge formula: crashPoint = (1 - e) / (1 - r) - e
        const e = CONFIG.HOUSE_EDGE;
        const r = 1 - randomFloat;
        const crashMultiplier = Math.max(1.00, (1 - e) / r - e);
        
        return {
            crashPoint: parseFloat(crashMultiplier.toFixed(2)),
            hash: hash,
            serverSeedHash: crypto.createHash('sha256').update(this.serverSeed).digest('hex').substring(0, 16),
            clientSeed: this.clientSeed,
            nonce: this.nonce,
            timestamp: Date.now()
        };
    }

    verifyResult(serverSeed, clientSeed, nonce, claimedHash) {
        const seedString = `${clientSeed}:${nonce}`;
        const hmac = crypto.createHmac('sha256', serverSeed);
        hmac.update(seedString);
        const calculatedHash = hmac.digest('hex');
        
        return {
            isValid: calculatedHash === claimedHash,
            calculatedHash: calculatedHash,
            claimedHash: claimedHash
        };
    }
}

// ======================
// API ENDPOINTS
// ======================

// Health check (required for free hosting)
app.get('/', (req, res) => {
    res.json({
        status: '🟢 Aviator Game API Running',
        version: '1.0.0',
        uptime: process.uptime(),
        freeTier: true,
        config: {
            houseEdge: `${CONFIG.HOUSE_EDGE * 100}%`,
            minBet: CONFIG.MIN_BET,
            maxBet: CONFIG.MAX_BET,
            provablyFair: true
        }
    });
});

// Health endpoint for monitoring
app.get('/health', (req, res) => {
    res.json({
        status: 'healthy',
        timestamp: Date.now(),
        gameActive: gameState.isGameActive,
        activePlayers: gameState.sessions.size,
        activeRound: !!gameState.currentRound
    });
});

// Start a new player session
app.post('/api/start-session', (req, res) => {
    try {
        const playerId = req.body.playerId || `player-${Date.now()}`;
        const sessionId = crypto.randomBytes(16).toString('hex');
        
        gameState.sessions.set(sessionId, {
            playerId: playerId,
            balance: CONFIG.STARTING_BALANCE,
            totalBets: 0,
            totalWon: 0,
            createdAt: Date.now(),
            lastActive: Date.now()
        });
        
        console.log(`👤 New session: ${playerId.substring(0, 8)}...`);
        
        res.json({
            sessionId: sessionId,
            balance: CONFIG.STARTING_BALANCE,
            minBet: CONFIG.MIN_BET,
            maxBet: CONFIG.MAX_BET,
            houseEdge: CONFIG.HOUSE_EDGE
        });
        
    } catch (error) {
        res.status(500).json({ error: 'Failed to create session' });
    }
});

// Start a new game round
app.post('/api/start-round', (req, res) => {
    try {
        if (!gameState.isGameActive) {
            return res.status(400).json({ error: 'Game is paused' });
        }
        
        if (gameState.currentRound) {
            return res.json({
                roundId: gameState.currentRound.id,
                status: 'already_running'
            });
        }
        
        const game = new ProvablyFairGame();
        const crashPoint = game.generateCrashPoint();
        
        // Create new round
        gameState.currentRound = {
            id: `round-${Date.now()}`,
            crashPoint: crashPoint.crashPoint,
            hash: crashPoint.hash,
            serverSeedHash: crashPoint.serverSeedHash,
            startTime: Date.now(),
            currentMultiplier: 1.00,
            isActive: true,
            totalBets: 0,
            totalAmount: 0
        };
        
        // Clear old bets
        gameState.activeBets = [];
        
        console.log(`🎮 New round: ${gameState.currentRound.id}`);
        console.log(`   Crash point: ${crashPoint.crashPoint}x`);
        console.log(`   Hash: ${crashPoint.hash.substring(0, 16)}...`);
        
        // Start round timeout (auto-crash after 30 seconds max)
        setTimeout(() => {
            if (gameState.currentRound?.isActive) {
                gameState.currentRound.isActive = false;
                console.log(`⏰ Round ${gameState.currentRound.id} auto-ended`);
            }
        }, 30000);
        
        res.json({
            roundId: gameState.currentRound.id,
            hash: crashPoint.hash,
            serverSeedHash: crashPoint.serverSeedHash,
            timestamp: Date.now()
        });
        
    } catch (error) {
        console.error('Start round error:', error);
        res.status(500).json({ error: 'Failed to start round' });
    }
});

// Get current round status
app.get('/api/round-status', (req, res) => {
    try {
        if (!gameState.currentRound || !gameState.currentRound.isActive) {
            return res.json({ 
                isActive: false,
                message: 'No active round'
            });
        }
        
        // Simulate multiplier increase (in real game, this would be real-time)
        const elapsedSeconds = (Date.now() - gameState.currentRound.startTime) / 1000;
        const baseMultiplier = 1 + (elapsedSeconds * 0.1); // Simulated growth
        
        // Add some randomness
        const randomFactor = 1 + (Math.random() * 0.05 - 0.025);
        gameState.currentRound.currentMultiplier = baseMultiplier * randomFactor;
        
        // Check if crashed
        const hasCrashed = gameState.currentRound.currentMultiplier >= 
                          gameState.currentRound.crashPoint;
        
        if (hasCrashed) {
            gameState.currentRound.isActive = false;
            gameState.currentRound.endTime = Date.now();
            
            // Process all active bets
            processRoundResults();
            
            // Add to history
            gameState.gameHistory.push({
                ...gameState.currentRound,
                activeBets: gameState.activeBets.length,
                houseProfit: calculateRoundProfit()
            });
            
            // Clear current round after short delay
            setTimeout(() => {
                if (gameState.currentRound?.id === gameState.currentRound.id) {
                    gameState.currentRound = null;
                }
            }, 5000);
            
            return res.json({
                isActive: false,
                crashed: true,
                finalMultiplier: gameState.currentRound.crashPoint,
                hash: gameState.currentRound.hash,
                roundId: gameState.currentRound.id
            });
        }
        
        res.json({
            isActive: true,
            currentMultiplier: parseFloat(gameState.currentRound.currentMultiplier.toFixed(2)),
            hash: gameState.currentRound.hash,
            roundId: gameState.currentRound.id,
            activeBets: gameState.activeBets.length
        });
        
    } catch (error) {
        console.error('Round status error:', error);
        res.status(500).json({ error: 'Failed to get round status' });
    }
});

// Place a bet
app.post('/api/place-bet', (req, res) => {
    try {
        const { sessionId, amount, autoCashout } = req.body;
        
        // Validation
        if (!sessionId || !gameState.sessions.has(sessionId)) {
            return res.status(401).json({ error: 'Invalid session' });
        }
        
        const betAmount = parseInt(amount);
        const cashoutAt = parseFloat(autoCashout);
        
        if (isNaN(betAmount) || betAmount < CONFIG.MIN_BET || betAmount > CONFIG.MAX_BET) {
            return res.status(400).json({ 
                error: `Bet must be between ${CONFIG.MIN_BET} and ${CONFIG.MAX_BET}` 
            });
        }
        
        if (!gameState.currentRound?.isActive) {
            return res.status(400).json({ error: 'No active round' });
        }
        
        const session = gameState.sessions.get(sessionId);
        
        // Check balance
        if (session.balance < betAmount) {
            return res.status(400).json({ error: 'Insufficient balance' });
        }
        
        // Deduct balance
        session.balance -= betAmount;
        session.totalBets += 1;
        session.lastActive = Date.now();
        
        // Create bet
        const bet = {
            id: `bet-${Date.now()}`,
            sessionId: sessionId,
            playerId: session.playerId,
            amount: betAmount,
            autoCashout: cashoutAt,
            placedAt: Date.now(),
            placedAtMultiplier: gameState.currentRound.currentMultiplier,
            roundId: gameState.currentRound.id,
            status: 'active',
            cashedOut: false,
            cashoutMultiplier: null
        };
        
        gameState.activeBets.push(bet);
        gameState.currentRound.totalBets += 1;
        gameState.currentRound.totalAmount += betAmount;
        gameState.totalBets += 1;
        
        console.log(`💰 Bet placed: ${session.playerId.substring(0, 8)} - ${betAmount} KES @ ${cashoutAt}x`);
        
        res.json({
            success: true,
            betId: bet.id,
            newBalance: session.balance,
            currentMultiplier: gameState.currentRound.currentMultiplier.toFixed(2)
        });
        
    } catch (error) {
        console.error('Place bet error:', error);
        res.status(500).json({ error: 'Failed to place bet' });
    }
});

// Cash out manually
app.post('/api/cashout', (req, res) => {
    try {
        const { sessionId, betId } = req.body;
        
        if (!sessionId || !gameState.sessions.has(sessionId)) {
            return res.status(401).json({ error: 'Invalid session' });
        }
        
        const bet = gameState.activeBets.find(b => b.id === betId && b.sessionId === sessionId);
        
        if (!bet) {
            return res.status(404).json({ error: 'Bet not found' });
        }
        
        if (bet.cashedOut) {
            return res.status(400).json({ error: 'Bet already cashed out' });
        }
        
        const currentMultiplier = gameState.currentRound?.currentMultiplier || 1.00;
        const payout = bet.amount * currentMultiplier;
        
        // Update bet
        bet.cashedOut = true;
        bet.cashoutMultiplier = currentMultiplier;
        bet.status = 'cashed_out';
        
        // Update player balance
        const session = gameState.sessions.get(sessionId);
        session.balance += payout;
        session.totalWon += (payout - bet.amount);
        
        // Update house profit
        gameState.houseProfit -= (payout - bet.amount);
        
        console.log(`💸 Cashout: ${session.playerId.substring(0, 8)} - ${bet.amount} KES @ ${currentMultiplier.toFixed(2)}x = ${payout.toFixed(2)} KES`);
        
        res.json({
            success: true,
            cashoutMultiplier: currentMultiplier.toFixed(2),
            payout: payout,
            newBalance: session.balance
        });
        
    } catch (error) {
        console.error('Cashout error:', error);
        res.status(500).json({ error: 'Failed to cashout' });
    }
});

// ======================
// ADMIN ENDPOINTS
// ======================

// Middleware to check admin token
function requireAdmin(req, res, next) {
    const authHeader = req.headers.authorization;
    
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ error: 'Admin token required' });
    }
    
    const token = authHeader.substring(7);
    
    if (token !== CONFIG.ADMIN_TOKEN) {
        return res.status(403).json({ error: 'Invalid admin token' });
    }
    
    next();
}

// Get game statistics
app.get('/api/admin/stats', requireAdmin, (req, res) => {
    try {
        const activeSessions = Array.from(gameState.sessions.values())
            .filter(s => Date.now() - s.lastActive < 300000); // Last 5 minutes
        
        res.json({
            bankroll: gameState.bankroll,
            houseProfit: gameState.houseProfit,
            totalBets: gameState.totalBets,
            activePlayers: activeSessions.length,
            activeBets: gameState.activeBets.length,
            currentRound: gameState.currentRound,
            isGameActive: gameState.isGameActive,
            gameHistory: gameState.gameHistory.slice(-10), // Last 10 rounds
            config: CONFIG
        });
        
    } catch (error) {
        console.error('Admin stats error:', error);
        res.status(500).json({ error: 'Failed to get stats' });
    }
});

// Control game state
app.post('/api/admin/control', requireAdmin, (req, res) => {
    try {
        const { action, value } = req.body;
        
        switch (action) {
            case 'pause_game':
                gameState.isGameActive = false;
                break;
                
            case 'resume_game':
                gameState.isGameActive = true;
                break;
                
            case 'force_crash':
                if (gameState.currentRound?.isActive) {
                    gameState.currentRound.isActive = false;
                    processRoundResults();
                }
                break;
                
            case 'set_house_edge':
                if (value >= 0.05 && value <= 0.20) {
                    CONFIG.HOUSE_EDGE = value;
                }
                break;
                
            case 'set_max_bet':
                if (value >= 100 && value <= 10000) {
                    CONFIG.MAX_BET = value;
                }
                break;
        }
        
        res.json({
            success: true,
            action: action,
            newState: {
                isGameActive: gameState.isGameActive,
                houseEdge: CONFIG.HOUSE_EDGE,
                maxBet: CONFIG.MAX_BET
            }
        });
        
    } catch (error) {
        console.error('Admin control error:', error);
        res.status(500).json({ error: 'Failed to execute control' });
    }
});

// ======================
// HELPER FUNCTIONS
// ======================

function processRoundResults() {
    if (!gameState.currentRound || gameState.activeBets.length === 0) {
        return;
    }
    
    const crashMultiplier = gameState.currentRound.crashPoint;
    let roundProfit = 0;
    
    gameState.activeBets.forEach(bet => {
        if (bet.cashedOut) return;
        
        const session = gameState.sessions.get(bet.sessionId);
        if (!session) return;
        
        if (bet.autoCashout <= crashMultiplier) {
            // Player would have cashed out
            const payout = bet.amount * bet.autoCashout;
            session.balance += payout;
            session.totalWon += (payout - bet.amount);
            roundProfit -= (payout - bet.amount);
            
            bet.status = 'auto_cashed_out';
            bet.cashoutMultiplier = bet.autoCashout;
        } else {
            // Player lost
            roundProfit += bet.amount;
            bet.status = 'lost';
        }
        
        bet.cashedOut = true;
    });
    
    gameState.houseProfit += roundProfit;
    gameState.bankroll += roundProfit;
    
    console.log(`📊 Round ended: Profit = ${roundProfit.toFixed(2)} KES, Total = ${gameState.houseProfit.toFixed(2)} KES`);
}

function calculateRoundProfit() {
    if (!gameState.currentRound || gameState.activeBets.length === 0) {
        return 0;
    }
    
    let profit = 0;
    const crashMultiplier = gameState.currentRound.crashPoint;
    
    gameState.activeBets.forEach(bet => {
        if (bet.cashedOut && bet.cashoutMultiplier) {
            profit -= (bet.amount * bet.cashoutMultiplier - bet.amount);
        } else if (bet.autoCashout <= crashMultiplier) {
            profit -= (bet.amount * bet.autoCashout - bet.amount);
        } else {
            profit += bet.amount;
        }
    });
    
    return profit;
}

// ======================
// SERVER START
// ======================

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
    console.log('='.repeat(50));
    console.log('🚀 AVIATOR GAME BACKEND STARTED');
    console.log('='.repeat(50));
    console.log(`📡 Port: ${PORT}`);
    console.log(`💰 Bankroll: ${gameState.bankroll.toLocaleString()} KES`);
    console.log(`🎯 House Edge: ${CONFIG.HOUSE_EDGE * 100}%`);
    console.log(`🎰 Min/Max Bet: ${CONFIG.MIN_BET}/${CONFIG.MAX_BET} KES`);
    console.log(`🔐 Admin Token: ${CONFIG.ADMIN_TOKEN}`);
    console.log('='.repeat(50));
    console.log('✅ Ready for connections!');
});

// Handle graceful shutdown
process.on('SIGTERM', () => {
    console.log('🛑 Shutting down gracefully...');
    process.exit(0);
});