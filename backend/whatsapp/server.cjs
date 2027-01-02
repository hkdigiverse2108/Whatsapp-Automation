const http = require("node:http");
const { run, shutdown } = require("./sessions.cjs");
const secret = process.env.BRIDGE_SECRET;
if (!secret || secret.length < 32)
  throw Error("Configure BRIDGE_SECRET with at least 32 characters");
const server = http.createServer(async (req, res) => {
  res.setHeader("content-type", "application/json");
  if (req.url === "/health" && req.method === "GET")
    return res.end('{"ok":true}');
  if (
    req.method !== "POST" ||
    req.headers.authorization !== "Bearer " + secret
  ) {
    res.writeHead(403);
    return res.end("{}");
  }
  try {
    req.setEncoding("utf8");
    let body = "";
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 140000000) throw Error("large");
    }
    const { workspace, action, data } = JSON.parse(body);
    res.end(JSON.stringify(await run(workspace, action, data)));
  } catch (err) {
    console.error("[bridge error]", err?.message || err);
    let reason = ["offline", "unknown", "invalid"].includes(err.message)
      ? err.message
      : "unavailable";
    res.writeHead(422);
    res.end(JSON.stringify({ reason, detail: String(err?.message || err).slice(0, 200) }));
  }
});
server.listen(3100, process.env.BRIDGE_HOST || "127.0.0.1");
for (const signal of ["SIGTERM", "SIGINT"])
  process.on(signal, async () => {
    server.close();
    await shutdown();
    process.exit();
  });
process.on("unhandledRejection", (err) => {
  console.error("[bridge unhandledRejection]", err?.message || err);
});
process.on("uncaughtException", (err) => {
  console.error("[bridge uncaughtException]", err?.message || err);
});
