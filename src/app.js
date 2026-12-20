import { createServer } from "node:http";
import { handleCreatorOAuthCallback } from "./bot/creator-oauth.js";

const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "x-content-type-options": "nosniff"
};

function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, JSON_HEADERS);
  response.end(JSON.stringify(payload));
}

export function createApp({ readinessCheck, prisma } = {}) {
  return createServer(async (request, response) => {
    let url;
    try {
      url = new URL(request.url ?? "/", "http://localhost");

      if (request.method === "GET" && url.pathname === "/creator/oauth/callback") {
        if (!prisma) {
          response.writeHead(503, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
          response.end("<!doctype html><html lang=\"en\"><meta charset=\"utf-8\"><title>Avero unavailable</title><p>Avero cannot complete this connection right now. Return to Discord and try again later.</p></html>");
          return;
        }
        const result = await handleCreatorOAuthCallback(url, prisma);
        response.writeHead(result.status, {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-store",
          "referrer-policy": "no-referrer",
          "x-content-type-options": "nosniff",
          "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'"
        });
        response.end("<!doctype html><html lang=\"en\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><title>Avero Creator Boost</title><body><main><h1>Avero Creator Boost</h1><p>" + result.message + "</p><p>You may close this page and return to Discord.</p></main></body></html>");
        return;
      }

      if (request.method === "GET" && url.pathname === "/health") {
        sendJson(response, 200, {
          status: "ok",
          service: "avero"
        });
        return;
      }

      if (request.method === "GET" && url.pathname === "/ready") {
        if (typeof readinessCheck !== "function") {
          sendJson(response, 503, {
            status: "not_ready",
            service: "avero",
            checks: { database: "not_configured" }
          });
          return;
        }
        await readinessCheck();
        sendJson(response, 200, {
          status: "ready",
          service: "avero",
          checks: { database: "ok" }
        });
        return;
      }

      sendJson(response, 404, {
        error: "Not Found",
        message: "The requested endpoint does not exist."
      });
    } catch (error) {
      if (url?.pathname === "/ready") {
        console.error("Readiness check failed:", error?.message ?? error);
        if (!response.headersSent) {
          sendJson(response, 503, {
            status: "not_ready",
            service: "avero",
            checks: { database: "failed" }
          });
        } else {
          response.destroy();
        }
        return;
      }
      console.error("Request handling failed:", error);
      if (!response.headersSent) {
        sendJson(response, 500, {
          error: "Internal Server Error",
          message: "An unexpected error occurred."
        });
      } else {
        response.destroy();
      }
    }
  });
}
