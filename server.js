
const express = require("express");

const app = express();
const PORT = process.env.PORT || 3000;

const API_KEY = process.env.ODDSRELAY_API_KEY;
const ACCESS_TOKEN = process.env.DWISE_ACCESS_TOKEN;

app.get("/", (req, res) => {
  res.json({
    service: "D-WISE API",
    status: "running"
  });
});

app.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

function authorized(req, res, next) {
  const auth = req.headers.authorization || "";

  if (!ACCESS_TOKEN || auth !== `Bearer ${ACCESS_TOKEN}`) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  next();
}

app.get("/quote", authorized, async (req, res) => {
  if (!API_KEY) {
    return res.status(500).json({
      error: "ODDSRELAY_API_KEY is not configured"
    });
  }

  try {
    const url = new URL("https://api.oddsrelay.io/v2/odds/raw");

    url.searchParams.set("region", "tz");
    url.searchParams.set("sports", "soccer");
    url.searchParams.set("bookmakers", "sportybet_tz");
    url.searchParams.set("inPlay", "exclude");
    url.searchParams.set("includeLinks", "false");
    url.searchParams.set("quote", "true");

    const response = await fetch(url, {
      headers: {
        "x-api-key": API_KEY,
        "accept": "application/json"
      }
    });

    const result = await response.text();

    res.status(response.status)
      .type(response.headers.get("content-type") || "application/json")
      .send(result);

  } catch (error) {
    res.status(502).json({
      error: "Could not contact OddsRelay"
    });
  }
});

app.get("/dashboard", (req, res) => {
  res.send(`
    <!doctype html>
    <html>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>D-WISE Test</title>
      </head>
      <body style="font-family:Arial;padding:20px">
        <h2>D-WISE – OddsRelay Test</h2>
        <p>Weka DWISE access token yako hapa. Usimpe mtu mwingine.</p>
        <input id="token" type="password" placeholder="DWISE access token" style="width:100%;padding:12px;box-sizing:border-box">
        <button onclick="runTest()" style="margin-top:12px;padding:12px">Check quote</button>
        <pre id="result" style="white-space:pre-wrap;overflow-wrap:anywhere"></pre>
        <script>
          async function runTest() {
            const token = document.getElementById("token").value;
            const output = document.getElementById("result");
            output.textContent = "Checking...";
            try {
              const response = await fetch("/quote", {
                headers: { "Authorization": "Bearer " + token }
              });
              output.textContent = "HTTP " + response.status + "\\n" + await response.text();
            } catch (error) {
              output.textContent = "Request failed: " + error.message;
            }
          }
        </script>
      </body>
    </html>
  `);
});
app.get("/check-cost", authorized, async (req, res) => {
  if (!API_KEY) {
    return res.status(500).json({ error: "API key missing" });
  }

  try {
    const url = new URL("https://api.oddsrelay.io/v2/odds/raw");

    url.searchParams.set("region", "tz");
    url.searchParams.set("sports", "soccer");
    url.searchParams.set("bookmakers", "sportybet_tz");
    url.searchParams.set("inPlay", "exclude");
    url.searchParams.set("includeLinks", "false");
    url.searchParams.set("quote", "true");

    const response = await fetch(url, {
      headers: {
        "x-api-key": API_KEY,
        "accept": "application/json"
      }
    });

    const quote = await response.json();

    if (!response.ok || !Number.isFinite(Number(quote.cost))) {
      return res.status(response.status || 502).json({
        error: "Quote check failed",
        details: quote
      });
    }

    return res.json({
      status: Number(quote.cost) <= MAX_REQUEST_COST
        ? "WITHIN_LIMIT"
        : "BLOCKED",
      estimated_cost: quote.cost,
      max_allowed_cost: MAX_REQUEST_COST,
      remaining: quote.remaining,
      rate_card: quote.rate_card,
      odds_fetched: false
    });

  } catch (error) {
    return res.status(502).json({
      error: "Could not check quote"
    });
  }
});
app.get("/odds", authorized, async (req, res) => {
    if (req.query.confirm !== "yes") {
    return res.status(403).json({
      status: "WAITING_FOR_APPROVAL",
      message: "Explicit approval required before fetching odds"
    });
  }
  if (!API_KEY) {
    return res.status(500).json({ error: "API key missing" });
  }

  try {
    const url = new URL("https://api.oddsrelay.io/v2/odds/raw");

    url.searchParams.set("region", "tz");
    url.searchParams.set("sports", "soccer");
    url.searchParams.set("bookmakers", "sportybet_tz");
    url.searchParams.set("inPlay", "exclude");
    url.searchParams.set("includeLinks", "false");
    url.searchParams.set("quote", "true");

    const headers = {
      "x-api-key": API_KEY,
      "accept": "application/json"
    };

    const quoteResponse = await fetch(url, { headers });
    const quote = await quoteResponse.json();

    if (!quoteResponse.ok || !Number.isFinite(Number(quote.cost))) {
      return res.status(quoteResponse.status || 502).json({
        error: "Quote check failed",
        details: quote
      });
    }

    if (Number(quote.cost) > MAX_REQUEST_COST) {
      return res.status(403).json({
        status: "BLOCKED",
        reason: "Cost limit exceeded",
        cost: quote.cost,
        limit: MAX_REQUEST_COST
      });
    }

    url.searchParams.delete("quote");

    const oddsResponse = await fetch(url, { headers });
    const odds = await oddsResponse.text();

    res.status(oddsResponse.status)
      .type(oddsResponse.headers.get("content-type") || "application/json")
      .send(odds);

  } catch (error) {
    res.status(502).json({
      error: "Odds request failed"
    });
  }
});
app.listen(PORT, () => {
  console.log("D-WISE API is running");
});
