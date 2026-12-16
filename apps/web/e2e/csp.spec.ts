import { expect, test } from "./fixtures";

// Issue #36: the edge nginx is the single place that serves the web CSP, and
// the API keeps helmet's own policy. The fixtures.ts auto guard already fails
// any spec on console CSP violations; this spec additionally pins the header
// contract on representative marketing/auth/dashboard/blog routes.
const WEB_CSP_ROUTES = [
  "/",
  "/features",
  "/pricing",
  "/blog",
  "/blog/welcome-to-signalo",
  "/login",
  "/register",
  "/forgot-password",
  "/dashboard", // unauthenticated: Next redirects to /login, header still set
];

function cspHeaders(headers: { name: string; value: string }[]): string[] {
  return headers
    .filter((header) => header.name.toLowerCase() === "content-security-policy")
    .map((header) => header.value);
}

test.describe("edge Content-Security-Policy", () => {
  test("web HTML routes carry exactly one enforcing CSP", async ({
    request,
  }) => {
    for (const path of WEB_CSP_ROUTES) {
      const response = await request.get(path);
      expect(response.ok(), path).toBe(true);
      const policies = cspHeaders(response.headersArray());
      expect(policies, path).toHaveLength(1);
      expect(policies[0], path).toContain("default-src 'self'");
      expect(policies[0], path).toContain("frame-ancestors 'none'");
      expect(policies[0], path).not.toContain("unsafe-eval");
    }
  });

  test("API responses keep helmet's CSP without the web policy", async ({
    request,
  }) => {
    const response = await request.get("/api/health");
    expect(response.ok()).toBe(true);
    const policies = cspHeaders(response.headersArray());
    expect(policies).toHaveLength(1);
    // Helmet's default policy: no frame-ancestors 'none' and no 'https:' images.
    expect(policies[0]).toContain("default-src 'self'");
    expect(policies[0]).not.toContain("frame-ancestors 'none'");
    expect(policies[0]).not.toContain("img-src 'self' data: https:");
  });
});
