function factorial(n) { let r = 1; for (let i = 2; i <= n; i++) r *= i; return r; }
function poissonProbability(lambda, goals) { if (!Number.isFinite(lambda) || lambda < 0 || goals < 0) return 0; return Math.exp(-lambda) * Math.pow(lambda, goals) / factorial(goals); }
function scoreMatrix(homeXg, awayXg, maxGoals = 10) {
  const matrix = [];
  for (let h = 0; h <= maxGoals; h++) for (let a = 0; a <= maxGoals; a++) matrix.push({ homeGoals: h, awayGoals: a, probability: poissonProbability(homeXg, h) * poissonProbability(awayXg, a) });
  return matrix;
}
function probabilities(homeXg, awayXg) {
  const scores = scoreMatrix(homeXg, awayXg);
  const sum = fn => scores.reduce((a, s) => a + (fn(s) ? s.probability : 0), 0);
  const homeWin = sum(s => s.homeGoals > s.awayGoals), draw = sum(s => s.homeGoals === s.awayGoals), awayWin = sum(s => s.homeGoals < s.awayGoals);
  const over = n => sum(s => s.homeGoals + s.awayGoals > n);
  const under = n => 1 - over(n);
  const btts = sum(s => s.homeGoals > 0 && s.awayGoals > 0);
  const exactScores = scores.sort((a, b) => b.probability - a.probability).slice(0, 10);
  return { homeWin, draw, awayWin, over, under, btts, noBtts: 1 - btts, exactScores };
}
function estimateXg(stats) {
  const h = stats.home || {}, a = stats.away || {};
  const baseline = Number(stats.leagueAverageGoals || 1.35);
  const homeAttack = Number(h.goalsForPerMatch ?? baseline) / baseline;
  const awayDefense = Number(a.goalsAgainstPerMatch ?? baseline) / baseline;
  const awayAttack = Number(a.goalsForPerMatch ?? baseline) / baseline;
  const homeDefense = Number(h.goalsAgainstPerMatch ?? baseline) / baseline;
  return { homeXg: Math.max(0.05, baseline * homeAttack * awayDefense * 1.08), awayXg: Math.max(0.05, baseline * awayAttack * homeDefense * 0.92), source: stats.xgSource || 'historical-goals-fallback', quality: stats.xgSource ? 0.8 : 0.55 };
}
function fairOdds(probability) { return probability > 0 ? 1 / probability : null; }
function impliedProbability(odds) { return odds > 1 ? 1 / odds : null; }
function expectedValue(probability, odds) { return probability * odds - 1; }
function marketSelections(xg) {
  const p = probabilities(xg.homeXg, xg.awayXg);
  return [
    ['1X2', 'HOME', p.homeWin], ['1X2', 'DRAW', p.draw], ['1X2', 'AWAY', p.awayWin],
    ['DOUBLE_CHANCE', 'HOME_OR_DRAW', p.homeWin + p.draw], ['DOUBLE_CHANCE', 'DRAW_OR_AWAY', p.draw + p.awayWin],
    ['BTTS', 'YES', p.btts], ['BTTS', 'NO', p.noBtts], ['TOTAL_GOALS', 'OVER_2.5', p.over(2.5)], ['TOTAL_GOALS', 'UNDER_2.5', p.under(2.5)]
  ].map(([market, selection, probability]) => ({ market, selection, probability, fairOdds: fairOdds(probability) }));
}
function decide({ probability, odds, dataQuality = 0, uncertainty = 0, stale = false, minEv = 0.05 }) {
  const ev = expectedValue(probability, odds);
  const adjustedEv = ev - uncertainty;
  const decision = !stale && dataQuality >= 0.55 && probability > 0 && odds > 1 && adjustedEv >= minEv ? 'BET' : 'NO BET';
  return { decision, ev, adjustedEv, fairOdds: fairOdds(probability), impliedProbability: impliedProbability(odds) };
}
module.exports = { factorial, poissonProbability, scoreMatrix, probabilities, estimateXg, fairOdds, impliedProbability, expectedValue, marketSelections, decide };
