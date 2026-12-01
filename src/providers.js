const https = require('node:https');

class MockProvider {
  name = 'mock';
  async getFixtures() {
    return [{ id: 'mock-001', homeTeam: 'D-WISE United', awayTeam: 'Model City', league: 'Demo League', country: 'TZ', kickoff: new Date(Date.now() + 86400000).toISOString(), stats: { leagueAverageGoals: 1.35, home: { goalsForPerMatch: 1.65, goalsAgainstPerMatch: 0.95 }, away: { goalsForPerMatch: 1.25, goalsAgainstPerMatch: 1.4 } } }];
  }
  async getCoverage() { return { provider: this.name, mode: 'mock', paidOddsFetched: false, leagues: ['Demo League'], supportedMarkets: ['1X2', 'DOUBLE_CHANCE', 'BTTS', 'TOTAL_GOALS'], unsupportedMarkets: ['DRAW_NO_BET', 'ASIAN_HANDICAP', 'EUROPEAN_HANDICAP', 'TEAM_TOTAL_GOALS', 'FIRST_HALF', 'HALF_TIME_FULL_TIME', 'CORNERS', 'CARDS', 'PLAYER_MARKETS'] }; }
  async getOdds() { throw new Error('Mock provider has no bookmaker odds; use explicit odds input for paper analysis'); }
}

class OddsRelayProvider {
  name = 'oddsrelay';
  constructor(config) { this.config = config; }
  async getCoverage() {
    if (this.config.ODDSRELAY_METADATA_ENABLED !== 'true') return { provider: this.name, status: 'disabled', reason: 'Metadata endpoint not enabled; no external request made', paidOddsFetched: false };
    return { provider: this.name, status: 'not-configured', reason: 'Configure a documented free metadata endpoint before use', paidOddsFetched: false };
  }
  async getFixtures() { return []; }
  async getOdds() {
    if (this.config.PAID_ODDS_ENABLED !== 'true') throw new Error('Paid OddsRelay access is disabled by configuration');
    throw new Error('Paid OddsRelay access requires a separate explicit approval and is not enabled in this build');
  }
}
function createProvider(config) { return config.USE_MOCK_DATA === 'true' ? new MockProvider() : new OddsRelayProvider(config); }
module.exports = { MockProvider, OddsRelayProvider, createProvider };
