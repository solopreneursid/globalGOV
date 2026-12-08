import {loadRegional} from './board-regional.mjs';
import {countryBoard} from './country-board.mjs';
import {runAutonomousSlot} from "./autonomous-runtime-core.mjs";
// HQventures globalGOV — zero-dependency Cloudflare Worker, portable Fetch API.
import { FULL_HTML, FULL_APP_JS } from "./full-ui.mjs";
import { readReviewedCatalog } from "./reviewed-catalog.mjs";
import { handleUsajobsHistory, handleUsajobsAnnouncementText } from "./usajobs-history.mjs";
import { USAJOBS_HISTORY_HTML, USAJOBS_HISTORY_CSS, USAJOBS_HISTORY_JS } from "./usajobs-history-ui.mjs";
import { REVIEWED_UI_JS } from "./reviewed-ui.mjs";
import { ENHANCE_JS } from "./enhance.mjs";
import { FULL_CSS } from "./full-css.mjs";
import { handleCommunity } from "./community-api.mjs";
import { checkPortalAndStore, getPortalStatus, runScheduledPortalChecks } from "./source-monitor.mjs";
import { NYC_SOURCE, ingestNyc, nycPublicationGate } from "./nyc-feed.mjs";
import { DFE_SOURCE, ingestDfE, serveOfficialNotices, servePublicIngestionStatus } from "./official-feed.mjs";
import { OFFICIAL_UI_JS } from "./official-ui.mjs";
import {RELEASE_PREVIEW_HTML,RELEASE_PREVIEW_CSS,RELEASE_PREVIEW_JS} from "./release-preview-ui.mjs";
import { filterSources, REGIONAL_SOURCES } from "./regional-sources.mjs";
import {authorityRegistry} from "./authority-registry.mjs";
import { buildSourceConnectorInventory, fetchOfficialSource } from "./source-connectors.mjs";
import { getScheduledSourcePolicy, mergeSourcePolicySources, sourcePolicyAllowsUrl } from "./source-policy.mjs";
import { REGIONAL_UI_JS } from "./regional-ui.mjs";
import { MANITOBA, ingestManitoba } from "./manitoba-feed.mjs";
import {serveCollectorPlan,handleCollectorIngest} from "./collector-bridge.mjs";
import { expireKnownDeadlines, serveNoticeChanges } from "./notice-lifecycle.mjs";
import { handleModeration } from "./moderation-api.mjs";
import { MODERATION_HTML, MODERATION_JS } from "./moderation-ui.mjs";
import { PORTABLE_JS } from "./portable-bookmarks.mjs";
import { LITE_HTML, LITE_CSS, LITE_JS } from "./lite-ui.mjs";
import { ISRO_SOURCE, ingestIsro } from "./isro-feed.mjs";
import { SSB_SOURCE, ingestSsb } from "./ssb-feed.mjs";
// Cloudflare's scheduledTime is the *intended* UTC fire time, not when a
// delayed invocation happens to execute. Do not use Date.now() for routing.
// Keep the legacy three expressions until the staging schedule change sticks.
export const GOVRADAR_SINGLE_CRON="*/20 */3 * * *";
export function govradarScheduledTask(controller){
 const cron=controller?.cron||"";
 if(cron==="0 */3 * * *")return "portals";
 if(cron==="20 */3 * * *")return "uk";
 if(cron==="40 */3 * * *")return "manitoba";
 // Employment News research parser MUST NOT be activated by any Cron trigger.
 if(cron!==GOVRADAR_SINGLE_CRON)return null;
 const timestamp=controller?.scheduledTime;
 if(!Number.isSafeInteger(timestamp)||timestamp<=0)return null;
 const time=new Date(timestamp);
 const hour=time.getUTCHours(),minute=time.getUTCMinutes();
 if(hour%3!==0)return null;
 if(minute===0)return "portals";
 if(minute===20)return "uk";
 if(minute===40)return "manitoba";
 return null;
}
const VERSION = "2.8.0-preview";
export const SOURCES = authorityRegistry();
export const POLICY_SOURCES = mergeSourcePolicySources(SOURCES, [
  { id: DFE_SOURCE.id, name: DFE_SOURCE.name, country: DFE_SOURCE.country, url: DFE_SOURCE.api },
  MANITOBA, ISRO_SOURCE, SSB_SOURCE, NYC_SOURCE,
  {id:"india-sdsc-shar",name:"Satish Dhawan Space Centre SHAR",country:"India",url:"https://apps.shar.gov.in/Recruitment/"}
]);

async function resolveScheduledSourcePolicy(env, sourceId, targetUrl) {
  if (env?.REQUIRE_SOURCE_POLICY_REGISTRY !== "true") return { required: false };
  const source = POLICY_SOURCES.find(item => item.id === sourceId);
  if (!source || !env?.SOURCE_POLICY_POOL) {
    return { required: true, source, errorCode: "source_policy_registry_unavailable" };
  }
  try {
    const policy = await getScheduledSourcePolicy(env.SOURCE_POLICY_POOL, source);
    if (!policy) return { required: true, source, errorCode: "source_policy_review_required" };
    if (!sourcePolicyAllowsUrl(policy, targetUrl)) {
      return { required: true, source, errorCode: "source_policy_path_not_approved" };
    }
    return { required: true, source, policy };
  } catch {
    return { required: true, source, errorCode: "source_policy_registry_unavailable" };
  }
}

export async function portablePublicationContext(env){
 if(env?.REQUIRE_SOURCE_POLICY_REGISTRY!=="true")return null;
 const allowedIds=[];
 const candidates=[{id:DFE_SOURCE.id,url:DFE_SOURCE.api},ISRO_SOURCE];
 if(env.SSB_AUTOMATED_ACCESS_APPROVED==="true")candidates.push(SSB_SOURCE);
 if(env.GLOBALGOV_NYC_PUBLICATION==="true")candidates.push(NYC_SOURCE);
 for(const source of candidates){
  const gate=await resolveScheduledSourcePolicy(env,source.id,source.url);
  const policy=gate.policy;
  if(policy&&(policy.commercialReuseApproved===true||policy.reuseStatus==="conditional")&&!["not_approved","review_required","not_assessed"].includes(policy.reuseStatus))allowedIds.push(source.id);
 }
 const nycGate=allowedIds.includes(NYC_SOURCE.id)?await nycPublicationGate(env.DB):{ready:false,reason:"not_enabled_or_policy_blocked"};
 return {allowedIds,nycGate};
}

async function recordSourcePolicyBlock(db, sourceId, targetUrl, errorCode) {
  const id = crypto.randomUUID();
  const now = Date.now();
  const details = JSON.stringify({
    origin: "self_hosted_scheduler",
    requestMade: false,
    publicationAuthorized: false,
    reason: errorCode
  });
  try {
    await db.prepare(
      "INSERT INTO source_connector_runs(id,source_id,started_at,finished_at,state,automation_status," +
      "http_status,fetched_bytes,documents_found,notices_candidate,accepted,rejected,source_url," +
      "response_sha256,error_code,details) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)"
    ).bind(id, sourceId, now, now, "blocked", "review_required", null, 0, 0, 0, 0, 0,
      targetUrl, null, errorCode, details).run();
    return { sourceId, state: "blocked", errorCode };
  } catch (error) {
    console.error(JSON.stringify({
      event: "source_policy_block_audit_failed",
      sourceId,
      reason: String(error?.message || error).slice(0, 120)
    }));
    return { sourceId, state: "error", errorCode: "source_policy_block_audit_failed" };
  }
}

function createReviewedSourceFetcher(source, policy) {
  return async input => {
    const targetUrl = typeof input === "string" ? input : input instanceof URL ? input.toString() : input?.url;
    const result = await fetchOfficialSource({
      source,
      url: targetUrl,
      fetcher: fetch,
      policyOverride: policy,
      maxBytes: policy.maxBytes,
      minIntervalMs: policy.minIntervalMs
    });
    return new Response(result.bytes, {
      status: result.status,
      headers: { "content-type": result.contentType }
    });
  };
}
const LEADS = [{"id":"rrb-je","title":"RRB Junior Engineer","authority":"Railway Recruitment Boards","country":"India","flag":"🇮🇳","stream":"Technical","category":"Railways","sourceId":"rrb","region":"All India"},{"id":"rrb-ntpc","title":"RRB NTPC (Graduate / Undergraduate)","authority":"Railway Recruitment Boards","country":"India","flag":"🇮🇳","stream":"Non-technical","category":"Railways","sourceId":"rrb","region":"All India"},{"id":"ibps-rrb","title":"IBPS Regional Rural Bank Officer / Assistant","authority":"Institute of Banking Personnel Selection","country":"India","flag":"🇮🇳","stream":"Non-technical","category":"Banking","sourceId":"ibps","region":"All India"},{"id":"ssc-chsl","title":"SSC CHSL / CGL Recruitment Cycles","authority":"Staff Selection Commission","country":"India","flag":"🇮🇳","stream":"Non-technical","category":"Examinations","sourceId":"ssc","region":"All India"},{"id":"jpsc-ccs","title":"Jharkhand Combined Civil Services","authority":"Jharkhand Public Service Commission","country":"India","flag":"🇮🇳","stream":"Non-technical","category":"State examinations","sourceId":"jpsc","region":"Jharkhand"},{"id":"upsc-ese","title":"UPSC Engineering Services Examination","authority":"Union Public Service Commission","country":"India","flag":"🇮🇳","stream":"Technical","category":"Engineering","sourceId":"upsc","region":"All India"},{"id":"upsc-cse","title":"UPSC Civil Services Examination","authority":"Union Public Service Commission","country":"India","flag":"🇮🇳","stream":"Non-technical","category":"Civil services","sourceId":"upsc","region":"All India"},{"id":"uk-fast-stream","title":"UK Civil Service Fast Stream","authority":"UK Civil Service","country":"United Kingdom","flag":"🇬🇧","stream":"Both","category":"Civil service","sourceId":"ukcivil","region":"United Kingdom"},{"id":"aps-graduate","title":"Australian Government Graduate Programs","authority":"Australian Public Service","country":"Australia","flag":"🇦🇺","stream":"Both","category":"Public service","sourceId":"aps","region":"Australia"},{"id":"us-federal","title":"USAJOBS Federal Career Openings","authority":"U.S. Office of Personnel Management","country":"United States","flag":"🇺🇸","stream":"Both","category":"Federal careers","sourceId":"usajobs","region":"United States"}];
const HTML = "<!doctype html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\n<meta name=\"theme-color\" content=\"#0c1230\"><meta name=\"description\" content=\"HQventures globalGOV: explore official government recruitment sources and track leads with clear verification labels.\">\n<meta name=\"robots\" content=\"noindex,nofollow\">\n<title>globalGOV — HQventures</title>\n<link rel=\"icon\" href=\"/icon.svg\" type=\"image/svg+xml\"><link rel=\"manifest\" href=\"/manifest.webmanifest\"><link rel=\"stylesheet\" href=\"/app.css\">\n<script defer src=\"/app.js\"></script>\n</head>\n<body>\n<a href=\"#main\" class=\"skip\">Skip to content</a>\n<div class=\"site\">\n<header class=\"topbar\">\n <a href=\"/\" class=\"brand\" aria-label=\"HQventures globalGOV home\"><span class=\"brand-symbol\" aria-hidden=\"true\"><svg viewBox=\"0 0 40 40\" fill=\"none\"><path d=\"M20 5L34 13V27L20 35L6 27V13L20 5Z\" stroke=\"currentColor\" stroke-width=\"2.5\"/><path d=\"M11 20H29M20 11V29\" stroke=\"currentColor\" stroke-width=\"2.5\" stroke-linecap=\"round\"/><circle cx=\"20\" cy=\"20\" r=\"5\" fill=\"currentColor\"/></svg></span><span><strong>globalGOV</strong><small>by HQventures</small></span></a>\n <nav class=\"topnav\" aria-label=\"Main\"><button class=\"navitem active\" data-tab=\"explore\" aria-current=\"page\">Explore</button><button class=\"navitem\" data-tab=\"sources\">Official sources</button><button class=\"navitem\" data-tab=\"saved\">Saved <span id=\"saved-badge\" class=\"navcount\">0</span></button><button class=\"navitem\" data-tab=\"about\">About</button></nav>\n <span class=\"header-pill\"><span class=\"dot\"></span>Early release</span>\n</header>\n<main id=\"main\">\n<section class=\"hero\" aria-labelledby=\"hero-title\">\n<div class=\"hero-copy\"><div class=\"eyebrow\"><span class=\"eyedot\"></span> HQVENTURES / PRODUCT 01 <span class=\"eyeseparator\">•</span> GOVERNMENT CAREERS</div>\n<h1 id=\"hero-title\">The opportunity is out there.<br><em>Find the signal.</em></h1>\n<p>One place to discover official recruitment portals, organize exam leads, and check sources before you act. Built for clarity, not hype.</p>\n<div class=\"hero-actions\"><button id=\"hero-explore\" class=\"primary\">Explore opportunities <span aria-hidden=\"true\">↗</span></button><button id=\"hero-sources\" class=\"secondary\">Browse sources <span aria-hidden=\"true\">→</span></button></div>\n<div class=\"hero-caption\"><span class=\"tinycheck\">✓</span> No account needed <span class=\"divider\">•</span> Free to use <span class=\"divider\">•</span> Open official links</div>\n</div>\n<div class=\"radar-visual\" aria-hidden=\"true\"><div class=\"radar-halo h1\"></div><div class=\"radar-halo h2\"></div><div class=\"radar-halo h3\"></div><div class=\"radar-ray\"></div><div class=\"radar-core\"><span>G</span></div><div class=\"signal-point p1\"></div><div class=\"signal-point p2\"></div><div class=\"signal-point p3\"></div><div class=\"radar-label l1\">DISCOVER <b>01</b></div><div class=\"radar-label l2\">VERIFY <b>02</b></div><div class=\"radar-label l3\">TRACK <b>03</b></div></div>\n</section>\n<div class=\"mainwrap\">\n<section class=\"stats\" aria-label=\"Catalog summary\">\n<div class=\"stat\"><span class=\"stat-icon purple\">↗</span><div><strong id=\"stat-sources\">—</strong><span>Official portals</span></div></div>\n<div class=\"stat\"><span class=\"stat-icon blue\">◎</span><div><strong id=\"stat-countries\">—</strong><span>Regions covered</span></div></div>\n<div class=\"stat\"><span class=\"stat-icon orange\">≋</span><div><strong id=\"stat-leads\">—</strong><span>Leads to verify</span></div></div>\n<div class=\"stat\"><span class=\"stat-icon green\">✓</span><div><strong id=\"stat-verified\">0</strong><span>Verified live vacancies</span></div></div>\n</section>\n<div class=\"integrity-banner\" role=\"note\"><span class=\"shield\">ⓘ</span><div><strong>Accuracy-first release</strong><p>Imported opportunities are <b>research leads, not confirmed open vacancies</b>. Always verify dates, citizenship requirements and application rules on the official site.</p></div><button class=\"inline-btn\" data-tab=\"about\">How we verify →</button></div>\n<section id=\"view-explore\" class=\"view\" aria-labelledby=\"explore-heading\">\n<div class=\"section-head\"><div><div class=\"overline\">DISCOVER</div><h2 id=\"explore-heading\">Opportunity radar</h2><p>Explore leads from the prototype. Each requires official confirmation before applying.</p></div><span class=\"muted-badge\">Research leads · unverified</span></div>\n<div class=\"filters\"><label class=\"searchbox\"><span aria-hidden=\"true\">⌕</span><input id=\"search\" type=\"search\" placeholder=\"Search exam, department, keyword…\" autocomplete=\"off\" aria-label=\"Search opportunity leads\"></label><label class=\"selectwrap\"><span>Country</span><select id=\"filter-country\" aria-label=\"Filter leads by country\"><option value=\"ALL\">All countries</option></select></label><label class=\"selectwrap\"><span>Stream</span><select id=\"filter-stream\" aria-label=\"Filter by stream\"><option value=\"ALL\">All streams</option><option value=\"Technical\">Technical</option><option value=\"Non-technical\">Non-technical</option><option value=\"Both\">Mixed streams</option></select></label><button id=\"reset\" class=\"reset\" type=\"button\">Clear filters</button></div>\n<div class=\"resultline\"><span id=\"results-count\" aria-live=\"polite\">Loading opportunities…</span><span>Official source verification required</span></div>\n<div id=\"leads-grid\" class=\"card-grid\" aria-live=\"polite\"></div>\n</section>\n<section id=\"view-sources\" class=\"view hidden\" aria-labelledby=\"sources-heading\">\n<div class=\"section-head\"><div><div class=\"overline\">SOURCE DIRECTORY</div><h2 id=\"sources-heading\">Straight to the source</h2><p>Explore official career and examination portals. Checking reachability does not verify job announcements.</p></div><span class=\"muted-badge\">Verified domain directory</span></div>\n<div class=\"filters\"><label class=\"searchbox\"><span aria-hidden=\"true\">⌕</span><input id=\"source-search\" type=\"search\" placeholder=\"Find a country, authority, sector…\" aria-label=\"Search official sources\"></label><label class=\"selectwrap\"><span>Country</span><select id=\"source-country\" aria-label=\"Filter sources by country\"><option value=\"ALL\">All countries</option></select></label></div>\n<div class=\"resultline\"><span id=\"sources-count\" aria-live=\"polite\"></span><span>Reachability checks are on demand</span></div><div id=\"sources-grid\" class=\"source-grid\"></div>\n</section>\n<section id=\"view-saved\" class=\"view hidden\" aria-labelledby=\"saved-heading\">\n<div class=\"section-head\"><div><div class=\"overline\">PERSONAL WORKSPACE</div><h2 id=\"saved-heading\">Saved opportunities</h2><p>Your bookmarks remain in this browser. No registration or personal data collection.</p></div><button id=\"clear-saved\" type=\"button\" class=\"reset\">Clear all bookmarks</button></div><div id=\"saved-grid\" class=\"card-grid\"></div>\n</section>\n<section id=\"view-about\" class=\"view hidden\" aria-labelledby=\"about-heading\">\n<div class=\"section-head\"><div><div class=\"overline\">TRANSPARENCY</div><h2 id=\"about-heading\">Built to earn your trust</h2><p>A transparent foundation for a reliable global government careers platform.</p></div></div>\n<div class=\"about-grid\"><article class=\"about-card\"><div class=\"about-icon\">01</div><h3>Discover</h3><p>Browse a curated directory of official public-sector career and exam portals. The directory is not a live vacancy feed.</p></article><article class=\"about-card\"><div class=\"about-icon\">02</div><h3>Verify</h3><p>Imported demo leads are explicitly marked unverified. A portal check only tests reachability, not vacancy freshness, deadline or eligibility.</p></article><article class=\"about-card\"><div class=\"about-icon\">03</div><h3>Track</h3><p>Save leads locally for quick return visits. They do not synchronize between devices; clearing browser storage removes bookmarks.</p></article></div>\n<div class=\"roadmap\"><div><span class=\"overline\">NEXT RELEASE</span><h3>Built for the long game</h3><p>Source-specific RSS/API adapters, evidence-backed live listings, verified date parsing, a review queue, and secure opt-in notifications will be added only when they work reliably. No simulated emails, fake logins or invented live status.</p></div><span class=\"roadmap-glyph\">↗</span></div>\n<p class=\"legal\">globalGOV is an independent HQventures product. It is not affiliated with government recruiting authorities. Always rely on the original official notification.</p>\n</section>\n<footer><div class=\"footerbrand\">◆ <strong>HQventures</strong><span>AI-powered venture studio</span></div><p>globalGOV · Product 01 · Information only, not an official application portal.</p></footer>\n</div>\n</main>\n<nav class=\"bottom-nav\" aria-label=\"Mobile navigation\"><button data-tab=\"explore\" class=\"active\" aria-label=\"Explore\"><span>⌕</span>Explore</button><button data-tab=\"sources\" aria-label=\"Official sources\"><span>◎</span>Sources</button><button data-tab=\"saved\" aria-label=\"Saved\"><span>♧</span>Saved</button><button data-tab=\"about\" aria-label=\"About\"><span>ⓘ</span>About</button></nav>\n</div><div id=\"toast\" role=\"status\" aria-live=\"polite\"></div>\n</body></html>";
const CSS = ":root{font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,\"Segoe UI\",sans-serif;color:#10152b;background:#f7f8fd;scroll-behavior:smooth}*{box-sizing:border-box}body{margin:0}button,input,select{font:inherit}button{cursor:pointer}a{color:inherit}button:focus-visible,a:focus-visible,input:focus-visible,select:focus-visible{outline:3px solid #7c6fff;outline-offset:3px}.hidden{display:none!important}.skip{position:absolute;top:-100px;z-index:200;background:white;padding:12px}.skip:focus{top:5px} .site{min-height:100vh}.topbar{height:80px;display:flex;align-items:center;gap:42px;padding:0 max(24px,calc((100vw - 1320px)/2));background:#fff;border-bottom:1px solid #eaedf5;position:relative;z-index:4}.brand{display:flex;align-items:center;gap:12px;text-decoration:none;white-space:nowrap}.brand-symbol{height:43px;width:43px;display:grid;place-items:center;background:#5449e8;border-radius:13px;color:white;box-shadow:0 7px 17px #584eeb2b}.brand-symbol svg{height:28px;width:28px}.brand strong{display:block;font-size:20px;letter-spacing:-.8px;font-weight:850}.brand small{display:block;font-size:11px;font-weight:700;color:#777f97;margin-top:-2px}.topnav{display:flex;align-items:center;gap:6px;margin-left:auto}.navitem{border:0;background:transparent;color:#747b91;border-radius:11px;padding:11px 17px;font-size:13px;font-weight:740;transition:.2s}.navitem.active,.navitem:hover{background:#f0efff;color:#5244dc}.navcount{background:#e5e1ff;border-radius:20px;padding:2px 7px;margin-left:3px}.header-pill{white-space:nowrap;border:1px solid #d6ede3;color:#267d55;background:#effcf5;border-radius:100px;padding:9px 12px;font-size:11px;font-weight:800}.dot,.eyedot{width:7px;height:7px;display:inline-block;background:#36bb85;border-radius:100%;margin-right:6px}.hero{max-width:100%;min-height:390px;background:#111939;overflow:hidden;position:relative;display:flex;justify-content:space-between;padding:62px max(24px,calc((100vw - 1320px)/2));color:white;isolation:isolate}.hero:before{content:\"\";position:absolute;inset:0;background:radial-gradient(circle at 72% 40%,#4e4be94e 0,transparent 39%),linear-gradient(115deg,#11172e 20%,#171e4b 70%,#19184b);z-index:-1}.hero:after{content:\"\";pointer-events:none;inset:0;position:absolute;background-image:linear-gradient(#ffffff05 1px,transparent 1px),linear-gradient(90deg,#ffffff05 1px,transparent 1px);background-size:36px 36px;mask-image:linear-gradient(90deg,transparent,#000)}.hero-copy{max-width:725px;z-index:2}.eyebrow{display:inline-flex;align-items:center;gap:6px;color:#c5c9ff;letter-spacing:2px;font-size:10px;font-weight:850}.eyeseparator{opacity:.5}.hero h1{font-size:clamp(34px,4vw,57px);line-height:1.12;letter-spacing:-2.5px;margin:21px 0;font-weight:850}.hero h1 em{font-style:normal;background:linear-gradient(90deg,#aab4ff,#67e0c5);background-clip:text;color:transparent}.hero-copy>p{max-width:560px;font-size:15px;line-height:1.82;color:#bac4dc;margin:0 0 25px}.hero-actions{display:flex;gap:12px;flex-wrap:wrap}.primary,.secondary{border:1px solid transparent;border-radius:12px;padding:13px 19px;font-size:13px;font-weight:800;display:inline-flex;align-items:center;gap:19px}.primary{background:#7a71ff;color:white;box-shadow:0 8px 23px #675eec50}.primary:hover{background:#8980ff}.secondary{background:#ffffff14;border-color:#ffffff38;color:white}.secondary:hover{background:#ffffff22}.hero-caption{margin-top:23px;display:flex;gap:11px;align-items:center;flex-wrap:wrap;color:#b0b9d1;font-size:11px;font-weight:600}.tinycheck{color:#74edcb;font-size:14px}.divider{opacity:.5}.radar-visual{width:360px;height:305px;position:absolute;right:max(50px,calc((100vw - 1350px)/2));top:31px;opacity:.96}.radar-halo{position:absolute;left:50%;top:50%;border:1px solid #9289ff55;border-radius:50%;transform:translate(-50%,-50%)}.radar-halo.h1{height:118px;width:118px}.radar-halo.h2{height:225px;width:225px;border-color:#9289ff45}.radar-halo.h3{height:310px;width:310px;border-color:#9289ff30}.radar-ray{width:310px;height:310px;left:25px;top:-2px;position:absolute;border-radius:50%;background:conic-gradient(from 0deg,transparent 0 290deg,#7a76f333 335deg,transparent 360deg);animation:spin 12s linear infinite}.radar-core{position:absolute;inset:0;display:grid;place-items:center}.radar-core span{width:83px;height:83px;border:1px solid #a8a0ff;display:grid;place-items:center;border-radius:23px;color:#e5e4ff;background:linear-gradient(145deg,#6b60e9,#282783);font-size:37px;font-weight:900;box-shadow:0 0 55px #6663ef66;transform:rotate(-9deg)}.signal-point{position:absolute;width:10px;height:10px;border-radius:50%;background:#72ebd5;box-shadow:0 0 0 5px #70efdb23,0 0 19px #72ebd5}.p1{top:71px;left:99px}.p2{top:185px;right:38px;background:#a6a4ff}.p3{top:249px;left:112px}.radar-label{position:absolute;background:#1b244acc;border:1px solid #9d9bff44;padding:8px 10px;border-radius:8px;font-size:9px;letter-spacing:1px;font-weight:700;color:#c7ceff;backdrop-filter:blur(5px)}.radar-label b{color:#68efd2;margin-left:6px}.l1{top:32px;left:30px}.l2{right:0;top:143px}.l3{bottom:16px;left:40px}@keyframes spin{to{transform:rotate(360deg)}}.mainwrap{max-width:1320px;padding:0 24px;margin:auto}.stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px;margin-top:25px}.stat{display:flex;align-items:center;gap:14px;padding:18px 20px;background:#fff;border:1px solid #e8eaf3;border-radius:17px;min-width:0;box-shadow:0 3px 12px #18213b06}.stat-icon{height:42px;width:42px;display:grid;place-items:center;border-radius:12px;font-size:23px;flex-shrink:0}.purple{background:#f0edff;color:#6a55ed}.blue{background:#eaf4ff;color:#4084dc}.orange{background:#fff4e6;color:#d59034}.green{background:#e9f9ef;color:#22a77e}.stat strong{display:block;font-size:23px;font-weight:850;line-height:1.1}.stat span:last-child{font-size:11px;color:#858da1;font-weight:650}.integrity-banner{display:flex;gap:13px;align-items:center;background:#f0f3ff;border:1px solid #dce3ff;margin-top:20px;border-radius:15px;padding:15px 18px}.integrity-banner .shield{width:29px;height:29px;flex-shrink:0;display:grid;place-items:center;border-radius:10px;background:#dfe7ff;color:#4357bd;font-size:19px}.integrity-banner>div{flex:1}.integrity-banner strong{font-size:12px;color:#3045a0}.integrity-banner p{font-size:11px;line-height:1.5;margin:3px 0 0;color:#607095}.inline-btn{border:0;color:#485de0;font-weight:800;font-size:11px;background:transparent;white-space:nowrap}.view{padding-top:35px;min-height:280px}.section-head{display:flex;align-items:center;justify-content:space-between;gap:20px;margin-bottom:22px}.overline{color:#7265dc;font-size:10px;font-weight:900;letter-spacing:2px;margin-bottom:7px}.section-head h2{font-size:26px;font-weight:850;letter-spacing:-1px;margin:0 0 5px}.section-head p{font-size:12px;color:#858da0;margin:0;line-height:1.6}.muted-badge{white-space:nowrap;font-size:11px;font-weight:750;color:#8d729b;background:#fbf0ff;padding:8px 10px;border:1px solid #f0dcf8;border-radius:40px}.filters{padding:13px;display:flex;align-items:stretch;gap:10px;background:#fff;border:1px solid #e5e8f1;border-radius:16px;box-shadow:0 4px 12px #22274404}.searchbox{flex:1;min-width:150px;position:relative;display:flex;align-items:center}.searchbox>span{position:absolute;left:13px;color:#898eab;font-size:24px;top:50%;transform:translateY(-52%)}.searchbox input{border:1px solid #e7e9f1;background:#f9faff;padding:12px 12px 12px 41px;border-radius:10px;width:100%;font-size:12px;min-width:0;color:#17213a}.selectwrap{width:175px;position:relative}.selectwrap span{position:absolute;top:5px;left:12px;color:#898ca6;font-size:9px;font-weight:800}.selectwrap select{width:100%;height:100%;min-height:43px;padding:17px 10px 6px;background:#f9faff;border:1px solid #e7e9f1;border-radius:10px;font-weight:700;font-size:11px;color:#272e50}.reset{border:1px solid #e7e8f0;background:#fff;padding:10px 15px;border-radius:10px;color:#747a93;font-size:11px;font-weight:800}.reset:hover{color:#5749d4;background:#f7f5ff}.resultline{display:flex;justify-content:space-between;gap:12px;color:#8c94a7;font-size:11px;margin:17px 3px}.resultline span:first-child{font-weight:800;color:#313c59}.card-grid,.source-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:15px}.lead-card,.source-card{background:#fff;border:1px solid #e8eaf2;border-radius:17px;padding:20px;display:flex;flex-direction:column;min-width:0;box-shadow:0 4px 16px #14213e05;transition:transform .15s,border-color .15s}.lead-card:hover,.source-card:hover{border-color:#cfc8ff;transform:translateY(-2px)}.card-top,.source-top{display:flex;justify-content:space-between;align-items:flex-start;gap:8px}.country-tag{display:inline-flex;align-items:center;gap:5px;font-size:10px;font-weight:800;color:#485376}.review-tag{padding:5px 8px;border-radius:100px;color:#976322;background:#fff5e5;border:1px solid #ffe7bb;font-size:9px;font-weight:850;white-space:nowrap}.lead-card h3,.source-card h3{font-size:16px;letter-spacing:-.3px;line-height:1.4;margin:17px 0 5px;font-weight:830}.lead-card .authority,.source-card .authority{color:#8790a4;font-size:11px;margin:0;line-height:1.6}.tags{display:flex;flex-wrap:wrap;gap:7px;margin:16px 0}.tag{border-radius:7px;background:#f2f4f9;color:#56617c;font-weight:700;font-size:10px;padding:6px 8px}.source-note{margin:0 0 18px;font-size:11px;color:#67748e;line-height:1.7}.card-bottom{margin-top:auto;padding-top:14px;border-top:1px solid #edf0f7;display:flex;gap:8px;align-items:center;justify-content:space-between}.card-bottom a,.source-card a{font-size:11px;text-decoration:none;font-weight:850;color:#6254da}.save-btn,.check-btn{border:1px solid #e6e8f1;background:#fafbff;color:#5e6780;padding:8px 10px;font-size:11px;font-weight:800;border-radius:8px}.save-btn[aria-pressed=true]{color:#654fd5;border-color:#c5bcf4;background:#f3f0ff}.source-card .card-bottom{align-items:center}.check-btn:hover{color:#5e51db;border-color:#c8c1ff}.check-status{font-size:10px;color:#718097;margin-top:10px;min-height:13px}.empty{grid-column:1/-1;text-align:center;padding:55px 22px;background:white;border:1px dashed #d9deec;border-radius:16px}.empty strong{font-size:15px}.empty p{font-size:12px;color:#8790a4;line-height:1.7}.about-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:15px}.about-card{background:#fff;padding:24px;border:1px solid #e8eaf2;border-radius:17px}.about-icon{display:inline-grid;place-items:center;width:40px;height:40px;border-radius:12px;background:#f1efff;color:#5f52d5;font-size:12px;font-weight:850}.about-card h3{font-size:16px}.about-card p,.roadmap p{font-size:12px;color:#72809a;line-height:1.8}.roadmap{display:flex;justify-content:space-between;gap:20px;background:#181e47;border-radius:19px;color:#fff;padding:26px;margin-top:17px}.roadmap h3{font-size:20px;margin:4px 0}.roadmap p{color:#b7c1e0;margin:0;max-width:750px}.roadmap-glyph{font-size:60px;color:#7b81ed}.legal{font-size:11px;color:#8a93a7;margin:25px 0}footer{border-top:1px solid #e9ebf2;margin-top:55px;padding:24px 0 32px;display:flex;justify-content:space-between;align-items:center;gap:15px;color:#8992a4;font-size:10px}.footerbrand{display:flex;gap:8px;align-items:center}.footerbrand strong{color:#262d50;font-size:13px}.footerbrand span{border-left:1px solid #d5d9e4;padding-left:8px}.bottom-nav{display:none}#toast{position:fixed;bottom:22px;right:20px;z-index:20;background:#1b2242;color:#fff;border-radius:10px;padding:12px 15px;box-shadow:0 10px 35px #11173544;font-size:12px;font-weight:650;max-width:340px;display:none}#toast.visible{display:block}@media(max-width:1050px){.radar-visual{right:-50px;opacity:.55}.hero-copy{max-width:650px}.topbar{gap:12px}.navitem{padding:11px}.header-pill{display:none}.card-grid,.source-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:700px){.topbar{height:64px;padding:0 18px}.brand-symbol{height:38px;width:38px}.brand strong{font-size:18px}.topnav{display:none}.hero{padding:28px 20px 25px;min-height:0}.hero h1{font-size:clamp(30px,8vw,40px);letter-spacing:-1.5px;margin:14px 0 13px}.hero-copy>p{font-size:12px;line-height:1.6;max-width:430px;margin-bottom:17px}.radar-visual{display:none}.eyebrow{font-size:9px;letter-spacing:.9px;gap:5px}.hero-actions{gap:9px}.primary,.secondary{padding:10px 11px;font-size:11px;gap:6px}.hero-caption{margin-top:14px;font-size:10px;gap:7px}.mainwrap{padding:0 15px}.stats{grid-template-columns:repeat(2,minmax(0,1fr));gap:9px;margin-top:14px}.stat{padding:12px;gap:10px;border-radius:13px}.stat-icon{height:35px;width:35px;font-size:19px}.stat strong{font-size:21px}.stat span:last-child{font-size:10px}.integrity-banner{align-items:flex-start;padding:13px;gap:9px}.integrity-banner .inline-btn{display:none}.section-head{margin-bottom:15px;align-items:flex-start}.section-head h2{font-size:23px}.section-head p{font-size:11px}.muted-badge{display:none}.view{padding-top:28px}.filters{flex-wrap:wrap;padding:10px;gap:9px}.searchbox{flex-basis:100%;min-width:100%}.selectwrap{width:calc(50% - 5px)}.filters .reset{width:100%}.card-grid,.source-grid,.about-grid{grid-template-columns:1fr;gap:11px}.lead-card,.source-card{padding:16px}.lead-card h3,.source-card h3{margin-top:14px}.resultline span:last-child{display:none}.roadmap{padding:20px}.roadmap-glyph{display:none}footer{margin-top:35px;padding-bottom:100px;flex-wrap:wrap}.bottom-nav{position:fixed;z-index:8;bottom:0;left:0;right:0;height:66px;background:#fff;border-top:1px solid #e5e8f3;display:grid;grid-template-columns:repeat(4,1fr);padding-bottom:env(safe-area-inset-bottom,0);box-shadow:0 -6px 25px #171c300d}.bottom-nav button{background:none;border:none;color:#8a91a7;font-size:10px;font-weight:800;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px}.bottom-nav button span{font-size:22px;font-weight:400}.bottom-nav button.active{color:#5c4fd8}#toast{bottom:79px;left:15px;right:15px;max-width:none}}@media(prefers-reduced-motion:reduce){*,*:before,*:after{scroll-behavior:auto!important;animation:none!important;transition:none!important}}";
const CLIENT_JS = "\"use strict\";\nconst $ = function(id){return document.getElementById(id);};\nconst state={tab:\"explore\",sources:[],leads:[],saved:new Set(),country:\"ALL\",stream:\"ALL\",search:\"\",sourceCountry:\"ALL\",sourceSearch:\"\"};\nfunction esc(s){return String(s).replace(/&/g,\"&amp;\").replace(/</g,\"&lt;\").replace(/>/g,\"&gt;\").replace(/\"/g,\"&quot;\").replace(/'/g,\"&#39;\");}\nfunction announce(s){const n=$(\"toast\");n.textContent=s;n.classList.add(\"visible\");clearTimeout(announce.t);announce.t=setTimeout(function(){n.classList.remove(\"visible\");},2500);}\nfunction saveLocal(){try{localStorage.setItem(\"hqventures_govradar_saved_v1\",JSON.stringify([...state.saved]));}catch(e){announce(\"Bookmarks cannot be saved in this browser mode.\");}}\nfunction tab(name){if(![\"explore\",\"sources\",\"saved\",\"about\"].includes(name))return;state.tab=name;document.querySelectorAll(\".view\").forEach(function(el){el.classList.toggle(\"hidden\",el.id!==\"view-\"+name);});document.querySelectorAll(\"[data-tab]\").forEach(function(el){const active=el.dataset.tab===name;el.classList.toggle(\"active\",active);if(el.classList.contains(\"navitem\")){if(active)el.setAttribute(\"aria-current\",\"page\");else el.removeAttribute(\"aria-current\");}});if(name===\"saved\")renderSaved();window.scrollTo({top:document.querySelector(\".stats\").getBoundingClientRect().top+window.scrollY-15,behavior:\"smooth\"});}\nfunction sourceOf(lead){return state.sources.find(function(s){return s.id===lead.sourceId;});}\nfunction leadCard(l){const src=sourceOf(l);const saved=state.saved.has(l.id);return '<article class=\"lead-card\"><div class=\"card-top\"><span class=\"country-tag\">'+esc(l.flag)+' '+esc(l.country)+'</span><span class=\"review-tag\">Needs verification</span></div><h3>'+esc(l.title)+'</h3><p class=\"authority\">'+esc(l.authority)+'</p><div class=\"tags\"><span class=\"tag\">'+esc(l.stream)+'</span><span class=\"tag\">'+esc(l.category)+'</span><span class=\"tag\">'+esc(l.region)+'</span></div><p class=\"source-note\">Imported research lead. Current vacancies, dates, citizenship rules and exam stage have not been verified.</p><div class=\"card-bottom\"><button class=\"save-btn\" type=\"button\" data-save=\"'+esc(l.id)+'\" aria-pressed=\"'+saved+'\">'+(saved?\"★ Saved\":\"☆ Save lead\")+'</button><a href=\"'+esc(src?src.url:\"#\")+'\" target=\"_blank\" rel=\"noopener noreferrer\">Check official source ↗</a></div></article>';}\nfunction renderLeads(){const q=state.search.trim().toLowerCase();const filtered=state.leads.filter(function(l){return(state.country===\"ALL\"||l.country===state.country)&&(state.stream===\"ALL\"||l.stream===state.stream||l.stream===\"Both\")&&(!q||(l.title+\" \"+l.authority+\" \"+l.region+\" \"+l.country+\" \"+l.category).toLowerCase().includes(q));});$(\"results-count\").textContent=filtered.length+\" of \"+state.leads.length+\" unverified leads\";$(\"leads-grid\").innerHTML=filtered.length?filtered.map(leadCard).join(\"\"):'<div class=\"empty\"><strong>No matches found</strong><p>Try removing a filter or exploring the official source directory.</p></div>';}\nfunction sourceCard(s){return '<article class=\"source-card\"><div class=\"source-top\"><span class=\"country-tag\">'+esc(s.flag)+' '+esc(s.country)+'</span><span class=\"tag\">'+esc(s.category)+'</span></div><h3>'+esc(s.name)+'</h3><p class=\"authority\">'+esc(s.note)+'</p><div class=\"card-bottom\"><a href=\"'+esc(s.url)+'\" target=\"_blank\" rel=\"noopener noreferrer\">Visit official site ↗</a><button type=\"button\" class=\"check-btn\" data-check=\"'+esc(s.id)+'\">Check site ↻</button></div><div class=\"check-status\" id=\"status-'+esc(s.id)+'\" aria-live=\"polite\">Not checked in this session</div></article>';}\nfunction renderSources(){const q=state.sourceSearch.trim().toLowerCase();const filtered=state.sources.filter(function(s){return(state.sourceCountry===\"ALL\"||s.country===state.sourceCountry)&&(!q||(s.name+\" \"+s.country+\" \"+s.category+\" \"+s.note).toLowerCase().includes(q));});$(\"sources-count\").textContent=filtered.length+\" of \"+state.sources.length+\" official portal links\";$(\"sources-grid\").innerHTML=filtered.length?filtered.map(sourceCard).join(\"\"):'<div class=\"empty\"><strong>No sources found</strong><p>Try a different country or search term.</p></div>';}\nfunction renderSaved(){const filtered=state.leads.filter(function(l){return state.saved.has(l.id);});$(\"saved-grid\").innerHTML=filtered.length?filtered.map(leadCard).join(\"\"):'<div class=\"empty\"><strong>No saved leads yet</strong><p>Explore opportunities and tap “Save lead” to keep them on this device.</p><button type=\"button\" class=\"primary\" data-tab=\"explore\">Explore leads →</button></div>';$(\"saved-badge\").textContent=state.saved.size;}\nasync function checkSource(id){const el=$(\"status-\"+id);if(!el)return;el.textContent=\"Checking website reachability…\";const btn=document.querySelector('[data-check=\"'+id+'\"]');if(btn)btn.disabled=true;try{const res=await fetch(\"/api/check?id=\"+encodeURIComponent(id),{headers:{\"Accept\":\"application/json\"}});const x=await res.json();el.textContent=(x.status===\"reachable\"?\"● Reachable\":x.status===\"restricted\"?\"● Site restricted automated checks\":\"● Could not confirm reachability\")+\" · \"+new Date(x.checkedAt).toLocaleTimeString();if(x.status===\"reachable\")el.style.color=\"#18875e\";else el.style.color=\"#ae7b37\";}catch(e){el.textContent=\"Unable to check source. Open the official site directly.\";el.style.color=\"#b36b40\";}finally{if(btn)btn.disabled=false;}}\nfunction populateCountries(){const countries=[...new Set(state.sources.map(function(s){return s.country;}))].sort();[\"filter-country\",\"source-country\"].forEach(function(id){const el=$(id);countries.forEach(function(c){const op=document.createElement(\"option\");op.value=c;op.textContent=c;el.appendChild(op);});});}\ndocument.addEventListener(\"click\",function(e){const t=e.target.closest(\"[data-tab],[data-save],[data-check]\");if(!t)return;if(t.dataset.tab){tab(t.dataset.tab);return;}if(t.dataset.save){if(state.saved.has(t.dataset.save))state.saved.delete(t.dataset.save);else state.saved.add(t.dataset.save);saveLocal();renderLeads();renderSaved();return;}if(t.dataset.check){checkSource(t.dataset.check);}});\n$(\"hero-explore\").addEventListener(\"click\",function(){tab(\"explore\");});$(\"hero-sources\").addEventListener(\"click\",function(){tab(\"sources\");});\n$(\"search\").addEventListener(\"input\",function(e){state.search=e.target.value;renderLeads();});$(\"filter-country\").addEventListener(\"change\",function(e){state.country=e.target.value;renderLeads();});$(\"filter-stream\").addEventListener(\"change\",function(e){state.stream=e.target.value;renderLeads();});\n$(\"reset\").addEventListener(\"click\",function(){state.search=\"\";state.country=\"ALL\";state.stream=\"ALL\";$(\"search\").value=\"\";$(\"filter-country\").value=\"ALL\";$(\"filter-stream\").value=\"ALL\";renderLeads();});\n$(\"source-search\").addEventListener(\"input\",function(e){state.sourceSearch=e.target.value;renderSources();});$(\"source-country\").addEventListener(\"change\",function(e){state.sourceCountry=e.target.value;renderSources();});\n$(\"clear-saved\").addEventListener(\"click\",function(){if(state.saved.size&&confirm(\"Remove all saved leads from this browser?\")){state.saved.clear();saveLocal();renderLeads();renderSaved();announce(\"Bookmarks cleared.\");}});\nasync function init(){try{const raw=JSON.parse(localStorage.getItem(\"hqventures_govradar_saved_v1\")||\"[]\");if(Array.isArray(raw))state.saved=new Set(raw.filter(function(v){return typeof v===\"string\";}));}catch(e){}try{const response=await fetch(\"/api/catalog\");if(!response.ok)throw Error(\"Unable to fetch catalog\");const data=await response.json();state.sources=data.sources||[];state.leads=data.leads||[];$(\"stat-sources\").textContent=state.sources.length;$(\"stat-countries\").textContent=new Set(state.sources.map(function(s){return s.country;})).size;$(\"stat-leads\").textContent=state.leads.length;$(\"stat-verified\").textContent=data.verifiedListings.length;populateCountries();renderLeads();renderSources();renderSaved();}catch(e){$(\"results-count\").textContent=\"Catalog could not be loaded\";$(\"leads-grid\").innerHTML='<div class=\"empty\"><strong>We could not load the directory</strong><p>Please refresh and try again. No sample data is being shown as live.</p></div>';}}\ninit();if(\"serviceWorker\" in navigator){window.addEventListener(\"load\",function(){navigator.serviceWorker.register(\"/sw.js\").catch(function(){});});}\n";
const SW_JS = "const NAME=\"govradar-shell-v7\";const FILES=[\"/\",\"/lite\",\"/lite.css\",\"/lite.js\",\"/lite.js?v=2.7.2\",\"/app.css\",\"/app.js\",\"/full.css\",\"/full-app.js\",\"/enhance.js\",\"/manifest.webmanifest\",\"/icon.svg\"];self.addEventListener(\"install\",event=>{event.waitUntil(caches.open(NAME).then(c=>c.addAll(FILES)));self.skipWaiting();});self.addEventListener(\"activate\",event=>{event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==NAME).map(k=>caches.delete(k)))));self.clients.claim();});self.addEventListener(\"fetch\",event=>{const url=new URL(event.request.url);if(event.request.method!==\"GET\"||url.origin!==location.origin||url.pathname.startsWith(\"/api/\"))return;if(!FILES.includes(url.pathname))return;event.respondWith(fetch(event.request).then(r=>{const copy=r.clone();if(r.ok)caches.open(NAME).then(c=>c.put(event.request,copy));return r;}).catch(()=>caches.match(event.request)));});";
const ICON = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 128 128\"><rect width=\"128\" height=\"128\" rx=\"28\" fill=\"#574bea\"/><path d=\"M64 13 109 39v50l-45 26-45-26V39Z\" fill=\"none\" stroke=\"#fff\" stroke-width=\"7\"/><path d=\"M36 64h56M64 36v56\" stroke=\"#d9e1ff\" stroke-width=\"7\" stroke-linecap=\"round\"/><circle cx=\"64\" cy=\"64\" r=\"15\" fill=\"#fff\"/></svg>";
const MANIFEST = {"name":"globalGOV by HQventures","short_name":"globalGOV","description":"Official government recruitment source directory and personal research leads","start_url":"/","scope":"/","display":"standalone","background_color":"#f7f8fd","theme_color":"#0c1230","icons":[{"src":"/icon.svg","sizes":"any","type":"image/svg+xml","purpose":"any maskable"}]};
const OPENAPI = {"openapi":"3.1.0","info":{"title":"globalGOV Public Catalog API","version":"2.5.0","description":"Government/public sector directory with national, state, province, devolved and municipal sources. Source-labelled official notices from UK education and Manitoba government RSS, with verified source-domain validation; no claimed global automatic coverage."},"servers":[{"url":"/"}],"paths":{"/api/health":{"get":{"summary":"Worker health","responses":{"200":{"description":"Service status"}}}},"/api/catalog":{"get":{"summary":"Official source directory and unverified leads","responses":{"200":{"description":"Public JSON catalog; verifiedListings is empty until trusted ingestion"}}}},"/api/check":{"get":{"summary":"Website reachability check only","parameters":[{"name":"id","in":"query","required":true,"schema":{"type":"string"},"description":"Allowlisted source ID"}],"responses":{"200":{"description":"Website reachability only"},"404":{"description":"Unknown source ID"}}}},"/api/source-status":{"get":{"summary":"Persisted official website reachability status, checked on a limited schedule","responses":{"200":{"description":"Last checked status; unconfirmed is not an outage and does not indicate vacancy information."},"503":{"description":"Status storage unavailable"}}}},"/api/notices":{"get":{"summary":"Official-source notices from multiple employers including Manitoba provincial government and publicly funded UK education","parameters":[{"name":"limit","in":"query","schema":{"type":"integer","minimum":1,"maximum":50}},{"name":"page","in":"query","schema":{"type":"integer","minimum":1}},{"name":"stream","in":"query","schema":{"type":"string","enum":["Technical","Non-technical","Unclassified"]}},{"name":"q","in":"query","schema":{"type":"string","maxLength":60}},{"name":"country","in":"query","schema":{"type":"string"}},{"name":"jurisdiction","in":"query","schema":{"type":"string"}},{"name":"level","in":"query","schema":{"type":"string"}},{"name":"source","in":"query","schema":{"type":"string"}}],"responses":{"200":{"description":"Imported notice records with official source link and closing date, not independently verified."},"503":{"description":"Database unavailable"}}}},"/api/release-preview/notices":{"get":{"summary":"Read-only UK-only commercial-release candidate preview; not an authorized public launch","parameters":[{"name":"source","in":"query","schema":{"type":"string","enum":["uk-dfe-teaching-vacancies"]}},{"name":"country","in":"query","schema":{"type":"string"}},{"name":"page","in":"query","schema":{"type":"integer","minimum":1}},{"name":"limit","in":"query","schema":{"type":"integer","minimum":1,"maximum":50}}],"responses":{"200":{"description":"Only approved UK DfE records; releaseProfile=uk_only_release_preview, publicLaunchAuthorized=false"},"403":{"description":"Unapproved source requested"},"503":{"description":"Database or source-rights policy unavailable"}}}},"/api/ingestion-status":{"get":{"summary":"Read-only audit of official-source feed imports","responses":{"200":{"description":"Latest ingestion outcomes and stored-notice count"},"503":{"description":"Unavailable"}}}},"/api/jurisdictions":{"get":{"summary":"Filter the verified official portal directory by country, state/province, devolved territory, city or government tier","parameters":[{"name":"country","in":"query","schema":{"type":"string"}},{"name":"level","in":"query","schema":{"type":"string"}},{"name":"jurisdiction","in":"query","schema":{"type":"string"}},{"name":"q","in":"query","schema":{"type":"string","maxLength":80}}],"responses":{"200":{"description":"Curated official portal entries; not live vacancy records"}}}},"/api/notice-changes":{"get":{"summary":"Source-observed edits to official notices (revised title or closing date), never inferred withdrawals","parameters":[{"name":"since","in":"query","schema":{"type":"integer"}},{"name":"limit","in":"query","schema":{"type":"integer","minimum":1,"maximum":30}}],"responses":{"200":{"description":"Audited source-origin changes and direct official links"},"503":{"description":"Change-history storage unavailable"}}}},"/api/moderation/reports":{"get":{"summary":"Founder-only community report review, with private Worker secret; disabled until configured","security":[{"founderSecret":[]}],"responses":{"200":{"description":"Pending reports for founder review"},"401":{"description":"Unauthorized"},"503":{"description":"Founder secret not configured"}}}},"/api/moderation/decide":{"post":{"summary":"Founder-only audited hide/dismiss decision","security":[{"founderSecret":[]}],"responses":{"200":{"description":"Recorded moderation action"},"401":{"description":"Unauthorized"}}}}},"components":{"securitySchemes":{"founderSecret":{"type":"apiKey","in":"header","name":"X-GovRadar-Moderator"}}}};
const SECURITY = {"X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","X-Frame-Options":"DENY","Permissions-Policy":"geolocation=(), camera=(), microphone=()","Cross-Origin-Resource-Policy":"same-origin"};
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const PUBLIC_FOOTER = '<footer class="gg-legal-footer" style="padding:24px;text-align:center;font-size:14px"><a href="/usajobs-history">Past USAJOBS announcements</a> · <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a> · <a href="mailto:connect@yorphives.com">Contact us</a></footer>';
const POLICY_CSP = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";
function policyPage(kind){
 const privacy=kind==="privacy";
 const title=privacy?"Privacy":"Terms and important information";
 const body=privacy?`
 <h2>Information saved on your device</h2><p>Saved jobs, searches, language choices and related preferences are stored in your browser. Clearing browser data or changing devices can remove them. You can remove saved items in the site or clear your browser's site data.</p>
 <h2>Using this website</h2><p>When you visit, your browser sends requests to our hosting provider. Basic technical information, such as your IP address and request details, may be processed to deliver and protect the site. Searches are sent to our server to find matching notices. Do not enter sensitive personal information in a search.</p>
 <p>We do not run email alerts on this preview. We do not use optional analytics or advertising trackers in the site code. If optional analytics are added, we will ask for your choice before using them.</p>
 <h2>Earlier community feature</h2><p>Community posting is paused. If you previously used it, your account, posts and replies may still be stored. Contact us to ask about access or deletion. Authenticated export and account deletion remain available to existing device credentials.</p>
 <h2>Contact</h2><p>For privacy questions or deletion requests, write to <a href="mailto:connect@yorphives.com">connect@yorphives.com</a>. External government websites have their own privacy policies.</p>`:`
 <h2>Check the official notice</h2><p>globalGOV is an independent directory and is not a government service. Jobs and dates can change or close early. We do not individually verify every listing. Check the original authority's notice for the closing time, eligibility, fees and how to apply.</p>
 <h2>Coverage</h2><p>Imported notices currently include UK Department for Education Teaching Vacancies. ISRO and SSB notices may appear after their source checks succeed. Other government job websites are provided as a directory; a link does not mean a vacancy is open.</p>
 <h2>Source credit</h2><p>UK Teaching Vacancies information contains public sector information licensed under the <a href="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/">Open Government Licence v3.0</a> (© Crown copyright). We do not charge to follow a listing or charge a fee or commission for contacting, interviewing or hiring a respondent to reused listings.</p>
 <p>SSB records, when available, are attributed to Sashastra Seema Bal, Ministry of Home Affairs, Government of India, under its <a href="https://recruitment.ssb.gov.in/websitepolicyUrl">website policy</a>. Open the official advertisement table and check the advertised post and dates.</p>
 <p>ISRO records, when available, are sourced from the Indian Space Research Organisation / Department of Space, Government of India, under its <a href="https://www.isro.gov.in/Website_Policy.html">website policy</a>.</p>
 <h2>USAJOBS historical public data</h2><p>The separate Past USAJOBS Announcements archive uses the publicly consumable Historic JOAs and Announcement Text APIs. USAJOBS public data may be reused for lawful commercial or noncommercial purposes under the <a href="https://developer.usajobs.gov/guides/terms-of-service">USAJOBS API Terms of Service</a>, subject to third-party restrictions, accurate attribution, retrieval dates and a clear statement that globalGOV is not affiliated with or endorsed by OPM. Historical records and instructions are not current vacancies or current application guidance. <a href="/usajobs-history">Open the historical archive</a>.</p>
 <h2>Contact</h2><p>Tell us about an incorrect or broken link at <a href="mailto:connect@yorphives.com">connect@yorphives.com</a>.</p>`;
 return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${title} · globalGOV</title><style>body{font:17px/1.6 system-ui,sans-serif;color:#203147;background:#f5f7fb;margin:0}main{max-width:740px;margin:32px auto;padding:24px;background:white;border-radius:16px}a{color:#234da9}h1,h2{line-height:1.25}h2{font-size:20px;margin-top:28px}p{overflow-wrap:anywhere}</style></head><body><main><p><a href="/">← Back to globalGOV</a></p><h1>${title}</h1><p>Preview information · 25 November 2026</p>${body}</main></body></html>`;
}
function respond(data, status = 200, type = "application/json; charset=utf-8", extra = {}) {
  return new Response(typeof data === "string" ? data : JSON.stringify(data), {
    status, headers: { ...SECURITY, "Content-Type": type, "Cache-Control": "public, max-age=300", ...extra }
  });
}
function JSONResponse(data, status = 200, cache = "public, max-age=300") {
  return respond(data, status, "application/json; charset=utf-8", { "Cache-Control": cache });
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/collector/ingest") return handleCollectorIngest(request,env);
    if (url.pathname === "/api/collector/plan") return request.method==="GET"?serveCollectorPlan(env?.DB):JSONResponse({error:"method_not_allowed"},405,"no-store");
    if (url.pathname.startsWith("/api/moderation/")) return JSONResponse({error:"community_paused"},503,"no-store");
    if (url.pathname.startsWith("/api/community/")) {
      // Retain authenticated data export and deletion for existing members.
      if((url.pathname==="/api/community/export"&&request.method==="GET") || (["/api/community/delete-account","/api/community/delete-post"].includes(url.pathname)&&request.method==="POST"))
        return handleCommunity(request, env, url.pathname, url);
      return JSONResponse({error:"community_paused",message:"Community is not open. Existing members may request their data or deletion."},503,"no-store");
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return JSONResponse({ error: "method_not_allowed" }, 405, "no-store");
    }
    const path = url.pathname;
    if(path==="/privacy"||path==="/terms")return respond(policyPage(path.slice(1)),200,"text/html; charset=utf-8",{"Content-Security-Policy":POLICY_CSP,"Cache-Control":"no-store","X-Robots-Tag":"noindex, nofollow"});
    if(path==="/usajobs-history")return respond(USAJOBS_HISTORY_HTML,200,"text/html; charset=utf-8",{"Content-Security-Policy":CSP,"Cache-Control":"no-store","X-Robots-Tag":"noindex, nofollow"});
    if(path==="/usajobs-history.css")return respond(USAJOBS_HISTORY_CSS,200,"text/css; charset=utf-8",{"Cache-Control":"public, max-age=3600"});
    if(path==="/usajobs-history.js")return respond(USAJOBS_HISTORY_JS,200,"text/javascript; charset=utf-8",{"Cache-Control":"public, max-age=300"});
    if(path==="/moderation"){
      const STAFF_CSP="default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";
      return respond(MODERATION_HTML,200,"text/html; charset=utf-8",{"Content-Security-Policy":STAFF_CSP,"Cache-Control":"private, no-store","X-Robots-Tag":"noindex, nofollow"});
    }
    if(path==="/moderation.js")return respond(MODERATION_JS,200,"text/javascript; charset=utf-8",{"Cache-Control":"private, no-store"});
    if(path==="/portable-bookmarks.js")return respond(PORTABLE_JS,200,"text/javascript; charset=utf-8",{"Cache-Control":"public, max-age=120"});
    if(path==="/jobs" || (env?.GLOBALGOV_COUNTRY_HOMEPAGE==="true" && ["/","/index.html"].includes(path))) return countryBoard(request,env?.DB,await portablePublicationContext(env),undefined,loadRegional);
    if (path === "/" || path === "/index.html") {
      const CLASSIC_CSP = "default-src 'none'; script-src 'self'; script-src-attr 'none'; style-src 'self' 'unsafe-inline'; font-src 'self'; connect-src 'self'; img-src 'self' data:; manifest-src 'self'; worker-src 'self'; base-uri 'self'; frame-ancestors 'none'";
      return respond(FULL_HTML.replace("</main>","</main>"+PUBLIC_FOOTER).replace("</body>",'<script defer src="/reviewed.js"></script></body>'), 200, "text/html; charset=utf-8", { "Content-Security-Policy": CLASSIC_CSP, "Cache-Control": "public, max-age=120", "X-Robots-Tag":"noindex, nofollow" });
    }
    if (path === "/lite" || path === "/lite/") return respond(LITE_HTML.replace("</body>",'<script defer src="/reviewed.js"></script></body>'), 200, "text/html; charset=utf-8", { "Content-Security-Policy": CSP, "Cache-Control": "public, max-age=120", "X-Robots-Tag":"noindex, nofollow" });
    if (path === "/lite.css") return respond(LITE_CSS, 200, "text/css; charset=utf-8", { "Cache-Control": "public, max-age=120" });
    if (path === "/lite.js") return respond(LITE_JS, 200, "text/javascript; charset=utf-8", { "Cache-Control": "public, max-age=120" });
    if (path === "/reviewed.js") return respond(REVIEWED_UI_JS, 200, "text/javascript; charset=utf-8", {"Cache-Control":"public, max-age=120"});
    if (path === "/full-app.js") return respond(FULL_APP_JS, 200, "text/javascript; charset=utf-8", { "Cache-Control": "public, max-age=120" });
    if (path === "/full.css") return respond(FULL_CSS, 200, "text/css; charset=utf-8", { "Cache-Control": "public, max-age=3600" });
    if (path === "/enhance.js") return respond(ENHANCE_JS, 200, "text/javascript; charset=utf-8", { "Cache-Control": "public, max-age=120" });
    if (path === "/official.js") return respond(OFFICIAL_UI_JS, 200, "text/javascript; charset=utf-8", { "Cache-Control": "public, max-age=120" });
    if (path === "/regional.js") return respond(REGIONAL_UI_JS, 200, "text/javascript; charset=utf-8", { "Cache-Control": "public, max-age=120" });
    if (path === "/app.css") return respond(CSS, 200, "text/css; charset=utf-8", { "Cache-Control": "public, max-age=3600" });
    if (path === "/app.js") return respond(CLIENT_JS, 200, "text/javascript; charset=utf-8", { "Cache-Control": "public, max-age=3600" });
    if (path === "/sw.js") return respond(SW_JS, 200, "text/javascript; charset=utf-8", { "Cache-Control": "no-cache", "Service-Worker-Allowed": "/" });
    if (path === "/icon.svg") return respond(ICON, 200, "image/svg+xml", { "Cache-Control": "public, max-age=86400" });
    if (path === "/manifest.webmanifest") return respond(MANIFEST, 200, "application/manifest+json");
    if (path === "/openapi.json") { const publicSpec=structuredClone(OPENAPI); publicSpec.info.version=VERSION; publicSpec.info.description="Government recruitment directory, source-gated active notices, and a separate closed USAJOBS historical archive. Check the original official announcement before applying."; publicSpec.paths["/api/reviewed-recruitment"]={get:{summary:"Reviewed recruitment documents and exam updates (staging only)",responses:{"200":{description:"Validated reviewed data or explicit withheld state"}}}}; publicSpec.paths["/api/usajobs/history"]={get:{summary:"Bounded closed USAJOBS Historic JOA search",parameters:[{name:"closeFrom",in:"query",required:true,schema:{type:"string",format:"date"}},{name:"closeTo",in:"query",required:true,schema:{type:"string",format:"date"}},{name:"series",in:"query",schema:{type:"string"}},{name:"agency",in:"query",schema:{type:"string"}},{name:"cursor",in:"query",schema:{type:"string"}}],responses:{"200":{description:"One bounded page of closed historical announcements"},"400":{description:"Invalid or unbounded query"}}}}; publicSpec.paths["/api/usajobs/announcement-text"]={get:{summary:"Exact-control-number lookup of archived USAJOBS announcement text",parameters:[{name:"controlNumber",in:"query",required:true,schema:{type:"string",pattern:"^[0-9]{1,20}$"}}],responses:{"200":{description:"Whitelisted public historical text fields"}}}}; delete publicSpec.paths["/api/moderation/reports"]; delete publicSpec.paths["/api/moderation/decide"]; return JSONResponse(publicSpec, 200, "public, max-age=3600"); }
    if (path === "/robots.txt") return respond("User-agent: *\nDisallow: /\n", 200, "text/plain; charset=utf-8");
    if (path === "/api/health") return JSONResponse({ status: "ok", service: "hqventures-govradar", version: VERSION, serverTime: new Date().toISOString() }, 200, "no-store");
    if(path==="/release-preview")return respond(RELEASE_PREVIEW_HTML,200,"text/html; charset=utf-8",{"Content-Security-Policy":CSP,"Cache-Control":"no-store","X-Robots-Tag":"noindex, nofollow"});
    if(path==="/release-preview.css")return respond(RELEASE_PREVIEW_CSS,200,"text/css; charset=utf-8",{"Cache-Control":"public, max-age=300"});
    if(path==="/release-preview.js")return respond(RELEASE_PREVIEW_JS,200,"application/javascript; charset=utf-8",{"Cache-Control":"public, max-age=300"});

    if (path === "/api/jurisdictions") return JSONResponse(filterSources(SOURCES,url.searchParams),200,"public, max-age=600");
    if (path === "/api/source-status") return getPortalStatus(env?.DB, SOURCES);
    if (path === "/api/source-connectors") {
      const inventory = buildSourceConnectorInventory(SOURCES);
      let policyRows = [];
      try {
        const result = await env.DB.prepare(
          "SELECT source_id,automated_access_status,reuse_status,reviewed_at,expires_at FROM source_policy_reviews"
        ).all();
        policyRows = result.results || [];
      } catch {
        // Cloudflare staging predates the self-hosted policy table; static first-party policy remains fail-closed.
      }
      const byId = new Map(policyRows.map(row => [row.source_id, row]));
      const sources = inventory.map(source => {
        const policy = byId.get(source.id);
        return {
          ...source,
          automationStatus: policy?.automated_access_status || source.automationStatus,
          reuseStatus: policy?.reuse_status || source.reuseStatus,
          policyReviewed: Boolean(policy?.reviewed_at),
          policyExpiresAt: policy?.expires_at || null
        };
      });
      return JSONResponse({ generatedAt: new Date().toISOString(), total: sources.length,
        automatedConnectors: sources.filter(x => x.automatedCollectionEnabled).length,
        directoryOnly: sources.filter(x => x.connector === "directory_only").length,
        policyReviewed: sources.filter(x => x.policyReviewed).length,
        sources, notice: "A directory entry is not permission to automate collection or republish content. Automated collection requires a current reviewed policy and robots approval." }, 200, "no-store");
    }
    if (path === "/api/reviewed-recruitment") return JSONResponse(await readReviewedCatalog(),200,"no-store");
    if(path==="/api/usajobs/history")return handleUsajobsHistory(request,{fetcher:env?.USAJOBS_FETCH||fetch});
    if(path==="/api/usajobs/announcement-text")return handleUsajobsAnnouncementText(request,{fetcher:env?.USAJOBS_FETCH||fetch});
    if (path === "/api/notices") return serveOfficialNotices(env?.DB,url.searchParams,"approved_staging",await portablePublicationContext(env));
    if (path === "/api/release-preview/notices") return serveOfficialNotices(env?.DB,url.searchParams,"uk_only_release_preview",await portablePublicationContext(env));
    if (path === "/api/ingestion-status") return servePublicIngestionStatus(env?.DB,await portablePublicationContext(env));
    if (path === "/api/notice-changes") return serveNoticeChanges(env?.DB,url.searchParams,"approved_staging",await portablePublicationContext(env));
    if (path === "/api/catalog") return JSONResponse({ version: VERSION, catalogUpdatedAt: "2026-11-16", sources: SOURCES, leads: [], verifiedListings: [], directoryTotal: SOURCES.length, newRegionalPortals: REGIONAL_SOURCES.length, notice: "State, province, devolved, prefectural and municipal portals are directories; they are not automatically imported vacancies. Source-gated UK, ISRO and SSB records are at /api/notices. USAJOBS Historic JOAs and Announcement Text are available as a separate closed-record archive at /usajobs-history. Email is not delivered." }, 200, "no-store");
    if (path === "/api/check") {
      const source = SOURCES.find(s=>s.id===url.searchParams.get("id"));
      if(!source)return JSONResponse({error:"unknown_source"},404,"no-store");
      const key=new Request(new URL("/api/check?id="+source.id,url.origin).toString());
      try {const cached=await caches.default.match(key);if(cached)return cached;}catch(e){}
      const observed=await checkPortalAndStore(source,env?.DB);
      const reply=JSONResponse({...observed,disclaimer:"Website reachability is not verification of a job opening, exam date, eligibility, admit card or result."},200,"public, max-age=900");
      try{await caches.default.put(key,reply.clone());}catch(e){}
      return reply;
    }
    return JSONResponse({ error: "not_found" }, 404, "no-store");
  },
  async scheduled(controller,env,ctx){
    const run=async()=>{
      const task=govradarScheduledTask(controller);
      if(env?.GLOBALGOV_AUTONOMOUS_RUNNER==="true"){
        if(!task)return {state:"blocked",reason:"unexpected_cron"};
        // Exclusive replacement: legacy UK, Manitoba and portal tasks never run in parallel.
        if(task!=="portals")return {state:"not_due",reason:"autonomous_slot_only"};
        if(env?.REQUIRE_SOURCE_POLICY_REGISTRY==="true")throw Error("hosted_autonomous_policy_registry_requires_portable_scheduler");
        const result=await runAutonomousSlot({db:env.DB,requireDbUsage:true,maintenance:true});
        console.log(JSON.stringify({event:"autonomous_collection",state:result.state,outcomes:result.outcomes,usage:result.usage}));
        return result;
      }
      const policyRequired=env?.REQUIRE_SOURCE_POLICY_REGISTRY==="true";
      let result;
      if(task==="uk"){
        if(!policyRequired) result=await ingestDfE(env.DB);
        else {
          const gate=await resolveScheduledSourcePolicy(env,DFE_SOURCE.id,DFE_SOURCE.api);
          result=gate.policy
            ? await ingestDfE(env.DB,createReviewedSourceFetcher(gate.source,gate.policy))
            : await recordSourcePolicyBlock(env.DB,DFE_SOURCE.id,DFE_SOURCE.api,gate.errorCode);
        }
      }
      else if(task==="manitoba"){
        if(!policyRequired) result=await ingestManitoba(env.DB);
        else {
          const gate=await resolveScheduledSourcePolicy(env,MANITOBA.id,MANITOBA.url);
          result=gate.policy
            ? await ingestManitoba(env.DB,createReviewedSourceFetcher(gate.source,gate.policy))
            : await recordSourcePolicyBlock(env.DB,MANITOBA.id,MANITOBA.url,gate.errorCode);
        }
      }
      else if(task==="portals"){
        const outcomes=await Promise.allSettled([
          runScheduledPortalChecks(env.DB,SOURCES),
          (async()=>{
            if(!policyRequired)return ingestIsro(env.DB);
            const gate=await resolveScheduledSourcePolicy(env,ISRO_SOURCE.id,ISRO_SOURCE.url);
            return gate.policy ? ingestIsro(env.DB)
              : recordSourcePolicyBlock(env.DB,ISRO_SOURCE.id,ISRO_SOURCE.url,gate.errorCode);
          })(),
          (async()=>{
            if(!policyRequired){
              return ingestSsb(env.DB,fetch,Date.now(),{
                automatedAccessApproved:env?.SSB_AUTOMATED_ACCESS_APPROVED==="true"
              });
            }
            const gate=await resolveScheduledSourcePolicy(env,SSB_SOURCE.id,SSB_SOURCE.url);
            if(!gate.policy) {
              return recordSourcePolicyBlock(env.DB,SSB_SOURCE.id,SSB_SOURCE.url,gate.errorCode);
            }
            if(env?.SSB_AUTOMATED_ACCESS_APPROVED!=="true") {
              return recordSourcePolicyBlock(env.DB,SSB_SOURCE.id,SSB_SOURCE.url,
                "ssb_explicit_access_approval_required");
            }
            return ingestSsb(env.DB,fetch,Date.now(),{
              automatedAccessApproved:true,sourcePolicy:gate.policy
            });
          })(),
          ...(policyRequired ? [(async()=>{
            const gate=await resolveScheduledSourcePolicy(env,NYC_SOURCE.id,NYC_SOURCE.url);
            return gate.policy ? ingestNyc(env.DB,gate.policy) : recordSourcePolicyBlock(env.DB,NYC_SOURCE.id,NYC_SOURCE.url,gate.errorCode);
          })()] : [])
        ]);
        result={
          portals:outcomes[0].status,
          isro:policyRequired && outcomes[1].status==="fulfilled" ? {state:outcomes[1].value?.state||"error"} : outcomes[1].status,
          ssb:policyRequired && outcomes[2].status==="fulfilled" ? {state:outcomes[2].value?.state||"error"} : outcomes[2].status,
          ...(policyRequired ? {nyc:outcomes[3].status==="fulfilled" ? {state:outcomes[3].value?.state||"error"} : outcomes[3].status} : {})
        };
      }
      else {
        console.error(JSON.stringify({event:"unrecognized_or_disabled_cron",cron:controller?.cron||""}));
        return;
      }
      await expireKnownDeadlines(env.DB);
      return result;
    };
    const task=run();
    if(ctx?.waitUntil){ctx.waitUntil(task);return;}
    await task;
  }
};
