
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

app.listen(PORT, () => {
  console.log("D-WISE API is running");
});
