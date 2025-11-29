// backend/server.js
require("dotenv").config();
const express = require("express");
const cors = require("cors");
const axios = require("axios");
const { createClient } = require("@supabase/supabase-js");

const app = express();
app.use(cors());
app.use(express.json());

// ✅ Supabase client
const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

// Health check
app.get("/", (req, res) => {
  res.json({ message: "API Proxy Server is running 🚀" });
});

// ✅ Get latest request history
app.get("/history", async (req, res) => {
  const { data, error } = await supabase
    .from("request_history")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(30);

  if (error) {
    console.error("Error fetching history:", error);
    return res.status(500).json({ error: "Failed to fetch history" });
  }

  res.json(data);
});
// ---------------- COLLECTIONS ----------------

// Get all collections
app.get("/collections", async (req, res) => {
  const { data, error } = await supabase
    .from("collections")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

// Create new collection
app.post("/collections", async (req, res) => {
  const { name } = req.body;
  if (!name) return res.status(400).json({ error: "Collection name required" });

  const { data, error } = await supabase
    .from("collections")
    .insert([{ name }])
    .select();

  if (error) return res.status(500).json({ error: error.message });
  res.json(data[0]);
});

// Get API requests inside a collection
app.get("/collections/:id/items", async (req, res) => {
  const { id } = req.params;

  const { data, error } = await supabase
    .from("collection_items")
    .select("*")
    .eq("collection_id", id);

  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

// Add request to a collection
app.post("/collections/:id/items", async (req, res) => {
  const { id } = req.params;
  const { url, method, headers, body } = req.body;

  const { data, error } = await supabase
    .from("collection_items")
    .insert([{ collection_id: id, url, method, headers, body }])
    .select();

  if (error) return res.status(500).json({ error: error.message });
  res.json(data[0]);
});


// ✅ Proxy endpoint + log to Supabase
app.post("/proxy", async (req, res) => {
  const {
    url,
    method = "GET",
    headers = {},
    params = {},
    body = {},
  } = req.body;

  if (!url) {
    return res.status(400).json({ error: "URL is required" });
  }

  const start = Date.now();

  try {
    const response = await axios({
      url,
      method,
      headers,
      params,
      data: method === "GET" || method === "DELETE" ? undefined : body,
      validateStatus: () => true, // allow all status codes
    });

    const timeTaken = Date.now() - start;
    const sizeInBytes = Buffer.byteLength(
      JSON.stringify(response.data ?? ""),
      "utf8"
    );

    // 🔹 Fire-and-forget insert into Supabase (no await, so UI is fast)
    supabase
      .from("request_history")
      .insert({
        url,
        method,
        headers,
        body,
        status: response.status,
      })
      .then(({ error }) => {
        if (error) console.error("Error saving history:", error);
      });

    res.json({
      status: response.status,
      statusText: response.statusText,
      timeTaken,
      size: sizeInBytes,
      headers: response.headers,
      data: response.data,
    });
  } catch (error) {
    const timeTaken = Date.now() - start;
    console.error("Proxy error:", error.message);


    // Optional: log failed request as status 0
    supabase
      .from("request_history")
      .insert({
        url,
        method,
        headers,
        body,
        status: 0,
      })
      .then(({ error }) => {
        if (error) console.error("Error saving failed history:", error);
      });



    if (error.response) {
      const sizeInBytes = Buffer.byteLength(
        JSON.stringify(error.response.data ?? ""),
        "utf8"
      );

      return res.json({
        status: error.response.status,
        statusText: error.response.statusText,
        timeTaken,
        size: sizeInBytes,
        headers: error.response.headers,
        data: error.response.data,
        errorMessage: "Request failed with response from server",
      });
    }

    res.status(500).json({
      status: 500,
      statusText: "Internal Proxy Error",
      timeTaken,
      size: 0,
      headers: {},
      data: null,
      errorMessage: error.message || "Unknown error",
    });
  }
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`Backend running on port ${PORT}`);
});
