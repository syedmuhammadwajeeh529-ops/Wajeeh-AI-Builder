import { randomBytes, randomUUID } from "node:crypto";
import { domainToASCII } from "node:url";
import { resolve4, resolveCname, resolveTxt } from "node:dns/promises";
import { getDatabasePool } from "../db.js";
import { decryptDeploymentSecret } from "./environment-secrets.js";
import { netlifyRequest } from "./netlify.js";

function domainError(status, message, code) {
  return Object.assign(new Error(message), { status, code });
}

export function normalizeDomain(value) {
  const input = String(value || "").trim().replace(/\.$/, "");
  if (["/", ":", "?", "#", "@", " "].some((character) => input.includes(character))) throw domainError(400, "Enter a valid fully qualified domain name.", "INVALID_DOMAIN");
  const domain = domainToASCII(input).toLowerCase();
  if (!domain || domain.length > 253 || domain.includes("://") || domain.includes("/") ||
      !domain.split(".").every((label) => label.length >= 1 && label.length <= 63 && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(label)) ||
      domain.split(".").length < 2 || !/[a-z]/i.test(domain.split(".").at(-1))) {
    throw domainError(400, "Enter a valid fully qualified domain name.", "INVALID_DOMAIN");
  }
  return domain;
}

export function normalizeChallengeHost(value, domain) {
  const supplied = String(value || "").trim().toLowerCase();
  const base = supplied.startsWith("netlify-challenge.") ? supplied.slice("netlify-challenge.".length) : supplied;
  const host = normalizeDomain(base);
  const allowed = new Set([domain, domain.split(".").slice(1).join(".")]);
  if (!allowed.has(host)) throw domainError(400, "The TXT challenge host must be the domain apex or its parent domain.", "INVALID_CHALLENGE_HOST");
  return `netlify-challenge.${host}`;
}

export function domainDnsInstructions(domain, recordType, siteUrl, challengeHost, challengeValue) {
  const siteHost = new URL(siteUrl).hostname;
  const records = recordType === "apex"
    ? [
        { type: "A", host: "@", value: "75.2.60.5", purpose: "Route the apex domain to Netlify." },
        { type: "ALIAS/ANAME", host: "@", value: "apex-loadbalancer.netlify.com", purpose: "Use this instead of the A record if your DNS provider supports it." },
      ]
    : [{ type: "CNAME", host: domain, value: siteHost, purpose: "Route the subdomain to the Netlify site." }];
  records.push({ type: "TXT", host: challengeHost, value: challengeValue, purpose: "Prove control of this domain before Netlify attaches it." });
  return records;
}

export async function inspectDomainDns(domain, recordType, siteHost, challengeHost, challengeValue, resolver = { resolve4, resolveCname, resolveTxt }) {
  let txtRecords = [];
  let aRecords = [];
  let cnameRecords = [];
  try { txtRecords = (await resolver.resolveTxt(challengeHost)).map((chunks) => chunks.join("")); } catch { /* not published yet */ }
  try { aRecords = await resolver.resolve4(domain); } catch { /* no A record */ }
  try { cnameRecords = (await resolver.resolveCname(domain)).map((value) => value.replace(/\.$/, "").toLowerCase()); } catch { /* no CNAME */ }
  const txtVerified = txtRecords.includes(challengeValue);
  const expectedCname = siteHost.replace(/\.$/, "").toLowerCase();
  const dnsVerified = recordType === "apex"
    ? aRecords.includes("75.2.60.5") || cnameRecords.includes("apex-loadbalancer.netlify.com")
    : cnameRecords.includes(expectedCname) || aRecords.includes("75.2.60.5");
  return { txtVerified, dnsVerified, records: { txt: txtRecords.length, a: aRecords, cname: cnameRecords } };
}

async function deploymentContext(db, deploymentId, ownerId) {
  const [rows] = await db.execute(
    `SELECT d.id, d.owner_id, d.project_id, d.status, p.provider_key, p.config
     FROM deployments d JOIN deployment_profiles p
       ON p.id = d.profile_id AND p.project_id = d.project_id AND p.owner_id = d.owner_id
     WHERE d.id = ? AND d.owner_id = ? LIMIT 1`,
    [deploymentId, ownerId],
  );
  if (!rows.length) throw domainError(404, "Deployment not found.", "DEPLOYMENT_NOT_FOUND");
  if (rows[0].status !== "ready") throw domainError(409, "Deploy the project successfully before adding a custom domain.", "DEPLOYMENT_NOT_READY");
  if (rows[0].provider_key !== "netlify") throw domainError(400, "Custom domains are currently supported for Netlify deployments.", "DOMAIN_PROVIDER_UNSUPPORTED");
  const config = typeof rows[0].config === "string" ? JSON.parse(rows[0].config) : rows[0].config;
  if (!config?.siteId) throw domainError(400, "The Netlify deployment profile is missing its siteId.", "NETLIFY_SITE_ID_MISSING");
  const [secrets] = await db.execute(
    "SELECT nonce, ciphertext, auth_tag, key_version FROM deployment_environment_secrets WHERE owner_id = ? AND project_id = ? AND secret_name = 'NETLIFY_AUTH_TOKEN' LIMIT 1",
    [ownerId, rows[0].project_id],
  );
  if (!secrets.length) throw domainError(400, "The NETLIFY_AUTH_TOKEN project secret is required.", "NETLIFY_TOKEN_MISSING");
  return { deployment: rows[0], config, token: decryptDeploymentSecret(secrets[0], ownerId, rows[0].project_id, "NETLIFY_AUTH_TOKEN") };
}

export async function createDeploymentDomain(deploymentId, ownerId, input) {
  const db = getDatabasePool();
  const { deployment, config, token } = await deploymentContext(db, deploymentId, ownerId);
  const domain = normalizeDomain(input.domain);
  const recordType = input.recordType === "apex" || input.recordType === "subdomain"
    ? input.recordType
    : (domain.split(".").length === 2 ? "apex" : "subdomain");
  const defaultChallengeBase = recordType === "apex" ? domain : domain.split(".").slice(1).join(".");
  const challengeHost = normalizeChallengeHost(input.challengeHost || defaultChallengeBase, domain);
  const challengeValue = randomBytes(24).toString("base64url");
  const site = await netlifyRequest(`/sites/${encodeURIComponent(config.siteId)}`, token, { method: "GET", headers: { accept: "application/json" } });
  const siteUrl = site.url || site.ssl_url;
  if (!siteUrl) throw domainError(502, "Netlify did not return the site's default URL.", "NETLIFY_SITE_URL_MISSING");
  const instructions = domainDnsInstructions(domain, recordType, siteUrl, challengeHost, challengeValue);
  const id = randomUUID();
  try {
    await db.execute(
      "INSERT INTO deployment_domains (id, deployment_id, owner_id, project_id, domain, record_type, challenge_host, challenge_value, dns_instructions) VALUES (?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS JSON))",
      [id, deploymentId, ownerId, deployment.project_id, domain, recordType, challengeHost, challengeValue, JSON.stringify(instructions)],
    );
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") throw domainError(409, "This domain is already registered to a deployment.", "DOMAIN_ALREADY_CLAIMED");
    throw error;
  }
  return { id, domain, status: "pending_verification", challengeHost, dnsInstructions: instructions };
}

export async function verifyDeploymentDomain(deploymentId, ownerId, domainId) {
  const db = getDatabasePool();
  const { config, token } = await deploymentContext(db, deploymentId, ownerId);
  const [rows] = await db.execute(
    "SELECT * FROM deployment_domains WHERE id = ? AND deployment_id = ? AND owner_id = ? LIMIT 1",
    [domainId, deploymentId, ownerId],
  );
  if (!rows.length) throw domainError(404, "Custom domain not found.", "DOMAIN_NOT_FOUND");
  const domain = rows[0];
  const site = await netlifyRequest(`/sites/${encodeURIComponent(config.siteId)}`, token, { method: "GET", headers: { accept: "application/json" } });
  const siteHost = new URL(site.url || site.ssl_url).hostname;
  const dns = await inspectDomainDns(domain.domain, domain.record_type, siteHost, domain.challenge_host, domain.challenge_value);
  if (!dns.txtVerified) {
    await db.execute("UPDATE deployment_domains SET status = 'pending_verification' WHERE id = ? AND owner_id = ?", [domainId, ownerId]);
    return { id: domainId, domain: domain.domain, status: "pending_verification", dnsInstructions: domain.dns_instructions, dns };
  }

  if (!domain.txt_verified_at) {
    await netlifyRequest(`/sites/${encodeURIComponent(config.siteId)}`, token, {
      method: "PATCH",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(site.custom_domain
        ? { domain_aliases: [...new Set([...(Array.isArray(site.domain_aliases) ? site.domain_aliases : []), domain.domain])], txt_record_value: domain.challenge_value }
        : { custom_domain: domain.domain, txt_record_value: domain.challenge_value }),
    });
    await db.execute("UPDATE deployment_domains SET txt_verified_at = CURRENT_TIMESTAMP(3) WHERE id = ? AND owner_id = ?", [domainId, ownerId]);
  }

  if (!dns.dnsVerified) {
    await db.execute("UPDATE deployment_domains SET status = 'pending_dns' WHERE id = ? AND owner_id = ?", [domainId, ownerId]);
    return { id: domainId, domain: domain.domain, status: "pending_dns", dnsInstructions: domain.dns_instructions, dns };
  }

  await db.execute("UPDATE deployment_domains SET dns_verified_at = CURRENT_TIMESTAMP(3), status = 'pending_ssl' WHERE id = ? AND owner_id = ?", [domainId, ownerId]);
  try {
    await netlifyRequest(`/sites/${encodeURIComponent(config.siteId)}/ssl`, token, {
      method: "POST", headers: { accept: "application/json" },
    });
  } catch { /* SSL provisioning can remain pending while Netlify completes DNS validation. */ }
  const refreshed = await netlifyRequest(`/sites/${encodeURIComponent(config.siteId)}`, token, { method: "GET", headers: { accept: "application/json" } });
  const sslEnabled = Boolean(refreshed.ssl);
  const status = sslEnabled ? "active" : "pending_ssl";
  await db.execute("UPDATE deployment_domains SET status = ?, ssl_enabled = ? WHERE id = ? AND owner_id = ?", [status, sslEnabled, domainId, ownerId]);
  return { id: domainId, domain: domain.domain, status, sslEnabled, dnsInstructions: domain.dns_instructions, dns };
}

export async function removeDeploymentDomain(deploymentId, ownerId, domainId) {
  const db = getDatabasePool();
  const { config, token } = await deploymentContext(db, deploymentId, ownerId);
  const [rows] = await db.execute(
    "SELECT domain FROM deployment_domains WHERE id = ? AND deployment_id = ? AND owner_id = ? LIMIT 1",
    [domainId, deploymentId, ownerId],
  );
  if (!rows.length) throw domainError(404, "Custom domain not found.", "DOMAIN_NOT_FOUND");
  const site = await netlifyRequest(`/sites/${encodeURIComponent(config.siteId)}`, token, { method: "GET", headers: { accept: "application/json" } });
  if (String(site.custom_domain || "").toLowerCase() === rows[0].domain) {
    const aliases = Array.isArray(site.domain_aliases) ? site.domain_aliases : [];
    const [nextPrimary, ...remainingAliases] = aliases;
    await netlifyRequest(`/sites/${encodeURIComponent(config.siteId)}`, token, {
      method: "PATCH", headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ custom_domain: nextPrimary || null, domain_aliases: remainingAliases }),
    });
  } else {
    const aliases = Array.isArray(site.domain_aliases) ? site.domain_aliases : [];
    await netlifyRequest(`/sites/${encodeURIComponent(config.siteId)}`, token, {
      method: "PATCH", headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ domain_aliases: aliases.filter((value) => String(value).toLowerCase() !== rows[0].domain) }),
    });
  }
  await db.execute("DELETE FROM deployment_domains WHERE id = ? AND deployment_id = ? AND owner_id = ?", [domainId, deploymentId, ownerId]);
  return { removed: true };
}
