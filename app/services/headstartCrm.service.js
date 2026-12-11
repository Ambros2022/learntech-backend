require("dotenv").config();
const axios = require("axios");

const DEFAULT_TOKEN_URL =
  "https://adminapi.headstartinfotech.com/lead_capture/v1/token";
const DEFAULT_LEADS_URL =
  "https://adminapi.headstartinfotech.com/lead_capture/v1/leads";

const REQUEST_TIMEOUT_MS = 15000;
const TOKEN_REFRESH_BUFFER_MS = 60_000;
const MAX_5XX_RETRIES = 2;

let cachedToken = null;
let tokenExpiresAt = 0;
let inFlightTokenPromise = null;

const INDIAN_STATE_CODES = {
  "andaman and nicobar islands": "AN",
  "andaman & nicobar": "AN",
  "andaman and nicobar": "AN",
  "andhra pradesh": "AP",
  "arunachal pradesh": "AR",
  assam: "AS",
  bihar: "BR",
  chandigarh: "CH",
  chhattisgarh: "CG",
  "dadra and nagar haveli and daman and diu": "DH",
  "dadra and nagar haveli": "DN",
  "dadra & nagar haveli": "DN",
  "daman and diu": "DD",
  "daman & diu": "DD",
  delhi: "DL",
  "new delhi": "DL",
  goa: "GA",
  gujarat: "GJ",
  haryana: "HR",
  "himachal pradesh": "HP",
  "jammu and kashmir": "JK",
  "jammu & kashmir": "JK",
  jharkhand: "JH",
  karnataka: "KA",
  kerala: "KL",
  ladakh: "LA",
  lakshadweep: "LD",
  "madhya pradesh": "MP",
  maharashtra: "MH",
  manipur: "MN",
  meghalaya: "ML",
  mizoram: "MZ",
  nagaland: "NL",
  odisha: "OD",
  orissa: "OD",
  puducherry: "PY",
  pondicherry: "PY",
  punjab: "PB",
  rajasthan: "RJ",
  sikkim: "SK",
  "tamil nadu": "TN",
  telangana: "TS",
  tripura: "TR",
  "uttar pradesh": "UP",
  uttarakhand: "UK",
  "west bengal": "WB",
};

const DIAL_CODE_COUNTRY_MAP = [
  { prefix: "91", countryCode: "IN" },
  { prefix: "971", countryCode: "AE" },
  { prefix: "966", countryCode: "SA" },
  { prefix: "974", countryCode: "QA" },
  { prefix: "968", countryCode: "OM" },
  { prefix: "965", countryCode: "KW" },
  { prefix: "973", countryCode: "BH" },
  { prefix: "977", countryCode: "NP" },
];

// Known campus / college names mapped from landing page URL slugs.
// Entries matching Headstart's Academic Structure populate General (Campus -> Course -> Specialization)
// AND all entries populate Lead Details -> Interested Campus (learntech_campus).
const SLUG_CAMPUS_MAP = [
  { match: "symbiosis-international-university-dubai", campus: "Symbiosis International University Dubai" },
  { match: "cu-online-mba-admission", campus: "Chandigarh University Online" },
  { match: "cadabams-psychology", campus: "Cadabams School of Psychology" },
  { match: "svyasa-", campus: "S-VYASA University" },
  { match: "yenepoya", campus: "Yenepoya Bangalore" },
  { match: "mohan-babu-university", campus: "Mohan Babu University" },
  { match: "alliance-university-online", campus: "Alliance Online" },
  { match: "alliance-ascent-college", campus: "Alliance Ascent College" },
  { match: "rv-university-mysuru", campus: "RV University Mysuru" },
  { match: "christ-online-university", campus: "Christ Online" },
  { match: "christ-university-bangalore", campus: "Christ University Bangalore" },
  { match: "amrita-university-online", campus: "Amrita Vishwa Vidyapeeth" },
  { match: "bds-mradc-admission", campus: "MR Ambedkar Dental College, Bengalore" },
  {
    match: "sri-venkateshwara-dental-college",
    campus: "Sri Venkateshwara Dental College and Hospital",
  },
  { match: "gibs-pgdm-admission", campus: "GIBS Business School Bangalore" },
  { match: "srinivas-university-mangalore", campus: "Srinivas University Mangalore" },
  { match: "st-joseph-university-bangalore", campus: "St. Joseph's University Bangalore" },
  { match: "oxford-medical-college", campus: "Oxford Medical College Bangalore" },
  { match: "bgs-and-sjb", campus: "BGS & SJB Group of Institutions" },
  { match: "sri-devaraj-urs", campus: "Sri Devaraj Urs University Kolar" },
  { match: "mount-carmel-college", campus: "Mount Carmel College Bangalore" },
  { match: "sri-sri-college-of-ayurvedic", campus: "Sri Sri College of Ayurvedic Science" },
  { match: "new-horizon-international-school", campus: "New Horizon International School" },
  { match: "new-horizon-schools", campus: "New Horizon Schools Bangalore" },
];

const SLUG_COURSE_MAP = [
  { match: "cu-online-mba-admission", course: "Online MBA" },
  { match: "bams-counselling-process", course: "BAMS" },
  { match: "college-admission-guidance", course: "BAMS" },
];

// Normalize S-VYASA B.Tech landing page combined strings ("B.Tech ...") into Course + Specialization
const SVYASA_BTECH_COURSE_MAP = {
  "b.tech computer science and engineering (cse)": {
    course: "B.Tech",
    specialization: "Computer Science & Engineering (CSE)",
  },
  "b.tech computer science and engineering (artificial intelligence & machine learning)": {
    course: "B.Tech",
    specialization: "CSE (Artificial Intelligence & Machine Learning)",
  },
  "b.tech computer science and engineering (internet of things, cyber security & blockchain technology)": {
    course: "B.Tech",
    specialization: "CSE (Internet of Things, Cybersecurity & Blockchain Technology)",
  },
  "b.tech computer science and engineering (data science)": {
    course: "B.Tech",
    specialization: "CSE (Data Science)",
  },
  "b.tech computer science and engineering (artificial intelligence)": {
    course: "B.Tech",
    specialization: "CSE (Artificial Intelligence)",
  },
  "b.tech (artificial intelligence & machine learning)": {
    course: "B.Tech",
    specialization: "Artificial Intelligence & Machine Learning",
  },
  "b.tech (artificial intelligence & data science)": {
    course: "B.Tech",
    specialization: "Artificial Intelligence & Data Science",
  },
  "b.tech (robotics & artificial intelligence)": {
    course: "B.Tech",
    specialization: "Robotics & Artificial Intelligence",
  },
  "b.tech (electronics & communication engineering)": {
    course: "B.Tech",
    specialization: "Electronics & Communication Engineering",
  },
  "b.tech (robotics & automation)": {
    course: "B.Tech",
    specialization: "Robotics & Automation",
  },
};

function getConfig() {
  return {
    tokenUrl: process.env.HEADSTART_TOKEN_URL || DEFAULT_TOKEN_URL,
    leadsUrl: process.env.HEADSTART_LEADS_URL || DEFAULT_LEADS_URL,
    clientId: process.env.HEADSTART_CLIENT_ID || "",
    clientSecret: process.env.HEADSTART_CLIENT_SECRET || "",
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeMobileNumber(rawPhone) {
  if (!rawPhone) return "";
  const cleaned = String(rawPhone).trim();
  const digitsOnly = cleaned.replace(/\D/g, "");

  if (digitsOnly.length === 10) {
    return digitsOnly;
  }
  if (digitsOnly.length === 12 && digitsOnly.startsWith("91")) {
    return digitsOnly.slice(2);
  }
  if (digitsOnly.length === 11 && digitsOnly.startsWith("0")) {
    return digitsOnly.slice(1);
  }
  if (cleaned.startsWith("+")) {
    for (const entry of DIAL_CODE_COUNTRY_MAP) {
      if (entry.prefix !== "91" && digitsOnly.startsWith(entry.prefix)) {
        const local = digitsOnly.slice(entry.prefix.length);
        if (local.length === 10) return local;
        if (local.length > 0 && local.length < 10) {
          return local.padStart(10, "0");
        }
      }
    }
  }
  if (digitsOnly.length > 10) {
    return digitsOnly.slice(-10);
  }
  if (digitsOnly.length >= 7 && digitsOnly.length < 10) {
    return digitsOnly.padStart(10, "0");
  }
  return cleaned;
}

function inferCountryCode(rawPhone, explicitCountryCode) {
  if (explicitCountryCode && String(explicitCountryCode).trim()) {
    return String(explicitCountryCode).trim().toUpperCase();
  }
  if (!rawPhone) return "IN";
  const cleaned = String(rawPhone).trim();
  const digitsOnly = cleaned.replace(/\D/g, "");
  if (digitsOnly.length === 10 || (digitsOnly.length === 11 && digitsOnly.startsWith("0"))) {
    return "IN";
  }
  if (cleaned.startsWith("+")) {
    for (const entry of DIAL_CODE_COUNTRY_MAP) {
      if (digitsOnly.startsWith(entry.prefix)) {
        return entry.countryCode;
      }
    }
  }
  return "IN";
}

function normalizeFullName(rawName) {
  if (!rawName) return "";
  const trimmed = String(rawName).trim().replace(/\s+/g, " ");
  if (trimmed.length > 50) {
    return trimmed.slice(0, 50).trim();
  }
  return trimmed;
}

function matchStateCode(text) {
  if (!text) return undefined;
  const trimmed = String(text).trim();
  const lower = trimmed.toLowerCase();
  if (INDIAN_STATE_CODES[lower]) return INDIAN_STATE_CODES[lower];
  if (/^[a-z]{2}$/i.test(trimmed)) return trimmed.toUpperCase();
  return undefined;
}

function parseLocation(rawState, rawCity, rawLocation) {
  let stateCode = "OT";
  let city = "Other";
  let resolvedStateName;

  const stateCandidate = (rawState || rawLocation || "").trim();
  if (stateCandidate) {
    const directCode = matchStateCode(stateCandidate);
    if (directCode) {
      stateCode = directCode;
      resolvedStateName = stateCandidate;
    } else if (stateCandidate.includes(",")) {
      const parts = stateCandidate
        .split(",")
        .map((p) => p.trim())
        .filter(Boolean);
      const lastPart = parts[parts.length - 1];
      const lastCode = matchStateCode(lastPart);
      if (lastCode) {
        stateCode = lastCode;
        resolvedStateName = lastPart;
        if (parts.length > 1 && !rawCity) {
          city = parts.slice(0, -1).join(", ");
        }
      } else if (!rawCity) {
        city = stateCandidate;
      }
    } else if (!rawCity) {
      city = stateCandidate;
    }
  }

  if (rawCity && String(rawCity).trim()) {
    city = String(rawCity).trim();
  }

  // Infer state_code KA for major Karnataka cities when no explicit state matched
  if (stateCode === "OT" && city) {
    const cityLower = city.toLowerCase();
    if (
      cityLower === "bangalore" ||
      cityLower === "bengaluru" ||
      cityLower === "mysore" ||
      cityLower === "mysuru" ||
      cityLower === "mangalore" ||
      cityLower === "mangaluru"
    ) {
      stateCode = "KA";
      resolvedStateName = "Karnataka";
    }
  }

  return { stateCode, city, resolvedStateName };
}

function inferCampusFromUrl(rawUrl) {
  if (!rawUrl) return undefined;
  const lower = String(rawUrl).toLowerCase();
  for (const entry of SLUG_CAMPUS_MAP) {
    if (lower.includes(entry.match)) {
      return entry.campus;
    }
  }
  return undefined;
}

function inferCampusFromNotes(rawNotes) {
  if (!rawNotes) return undefined;
  const text = String(rawNotes).trim();
  const knownCampuses = [
    "Symbiosis International University Dubai",
    "BITS Pilani, Dubai Campus",
    "BITS Pilani Dubai Campus",
  ];
  for (const name of knownCampuses) {
    if (text.toLowerCase().includes(name.toLowerCase())) {
      return name;
    }
  }
  return undefined;
}

function inferEntityNameFromUrlPath(rawUrl) {
  if (!rawUrl) return undefined;
  try {
    const pathname = new URL(rawUrl).pathname;
    const match = pathname.match(
      /^\/(?:college|university|school|abroad-university)(?:\/\d+)?\/([a-z0-9-]+)\/?$/i
    );
    if (!match || !match[1]) return undefined;
    return match[1]
      .split("-")
      .filter(Boolean)
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(" ");
  } catch {
    return undefined;
  }
}

function inferCourseFromUrl(rawUrl) {
  if (!rawUrl) return undefined;
  const lower = String(rawUrl).toLowerCase();
  for (const entry of SLUG_COURSE_MAP) {
    if (lower.includes(entry.match)) {
      return entry.course;
    }
  }
  return undefined;
}

function extractUtmFromUrl(rawUrl) {
  if (!rawUrl) return {};
  try {
    const parsed = new URL(rawUrl);
    return {
      utm_source: parsed.searchParams.get("utm_source") || undefined,
      utm_medium: parsed.searchParams.get("utm_medium") || undefined,
      utm_campaign: parsed.searchParams.get("utm_campaign") || undefined,
      utm_keyword:
        parsed.searchParams.get("utm_term") ||
        parsed.searchParams.get("utm_keyword") ||
        undefined,
    };
  } catch {
    return {};
  }
}

function buildLeadPayload(input) {
  const fullName = normalizeFullName(input.fullName);
  const email = input.email ? String(input.email).trim() : "";
  const mobileNumber = normalizeMobileNumber(input.mobileNumber);

  if (!fullName || fullName.length < 2 || !email || !mobileNumber) {
    return {
      valid: false,
      reason:
        "Missing required Headstart fields (full_name, email, mobile_number)",
    };
  }

  const externalLeadId = String(
    input.externalLeadId ||
      `learntech-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  ).slice(0, 100);

  const countryCode = inferCountryCode(input.mobileNumber, input.countryCode);
  const { stateCode, city, resolvedStateName } = parseLocation(
    input.state,
    input.city,
    input.location
  );
  const urlUtms = extractUtmFromUrl(input.fullUrl);

  const resolvedCampus =
    (input.campus && String(input.campus).trim()) ||
    (input.collegeName && String(input.collegeName).trim()) ||
    (input.school && String(input.school).trim()) ||
    inferCampusFromUrl(input.fullUrl) ||
    inferCampusFromNotes(input.notes) ||
    undefined;

  const fallbackFreeCampus = inferEntityNameFromUrlPath(input.fullUrl);

  const rawCourse =
    (input.course && String(input.course).trim()) ||
    (input.studentClass && String(input.studentClass).trim()) ||
    inferCourseFromUrl(input.fullUrl) ||
    (input.preferredCountry && String(input.preferredCountry).trim()
      ? `MBBS Abroad (${String(input.preferredCountry).trim()})`
      : undefined);

  let resolvedCourse = rawCourse;
  let resolvedSpecialization =
    input.specialization && String(input.specialization).trim()
      ? String(input.specialization).trim()
      : undefined;

  if (
    resolvedCampus === "S-VYASA University" &&
    rawCourse &&
    !resolvedSpecialization
  ) {
    const mapped = SVYASA_BTECH_COURSE_MAP[rawCourse.toLowerCase()];
    if (mapped) {
      resolvedCourse = mapped.course;
      resolvedSpecialization = mapped.specialization;
    }
  }

  const payload = {
    external_lead_id: externalLeadId,
    full_name: fullName,
    email,
    mobile_number: mobileNumber,
    country_code: countryCode,
    state_code: stateCode,
    city,
  };

  if (resolvedCampus) payload.campus = resolvedCampus;
  if (resolvedCourse) payload.course = resolvedCourse;
  if (resolvedSpecialization) payload.specialization = resolvedSpecialization;

  const utmSource = urlUtms.utm_source || input.utmSource;
  const utmMedium = urlUtms.utm_medium || input.utmMedium;
  const utmCampaign =
    urlUtms.utm_campaign || input.utmCampaign || input.sourceCampaign;
  const utmKeyword = urlUtms.utm_keyword || input.utmKeyword;

  if (utmSource) payload.utm_source = String(utmSource).trim();
  if (utmMedium) payload.utm_medium = String(utmMedium).trim();
  if (utmCampaign) payload.utm_campaign = String(utmCampaign).trim();
  if (utmKeyword) payload.utm_keyword = String(utmKeyword).trim();

  const fullUrl =
    input.fullUrl && /^https?:\/\//i.test(input.fullUrl)
      ? String(input.fullUrl).trim()
      : undefined;
  const referrerUrl =
    (input.referrerUrl && String(input.referrerUrl).trim()) ||
    (fullUrl ? fullUrl.split("?")[0] : undefined);

  if (referrerUrl) payload.referrer_url = referrerUrl;
  if (fullUrl) payload.full_url = fullUrl;

  // Free-text custom fields (always visible in Headstart CRM "Lead Details" tab
  // matching all configured Lead Extra Fields)
  const extraFields = {};
  const freeCollege =
    (input.collegeName && String(input.collegeName).trim()) ||
    (input.school && String(input.school).trim());
  const freeCampus =
    freeCollege ||
    resolvedCampus ||
    fallbackFreeCampus;
  const freeCourse =
    rawCourse && resolvedSpecialization && !rawCourse.includes(resolvedSpecialization)
      ? `${resolvedCourse} - ${resolvedSpecialization}`
      : rawCourse;
  const freeLocation =
    (input.location && String(input.location).trim()) ||
    (input.city && String(input.city).trim()) ||
    (input.state && String(input.state).trim());
  const freeState =
    resolvedStateName ||
    (stateCode && stateCode !== "OT" ? stateCode : undefined);
  const freeCity =
    (input.city && String(input.city).trim()) ||
    (city && city !== "Other" ? city : undefined);

  if (freeCampus) extraFields.learntech_campus = freeCampus;
  if (freeCollege || resolvedCampus || fallbackFreeCampus) {
    extraFields.learntech_college = freeCollege || resolvedCampus || fallbackFreeCampus;
  }
  if (freeCourse) extraFields.learntech_course = freeCourse;
  if (freeLocation) extraFields.learntech_location = freeLocation;
  if (freeState) extraFields.learntech_state = freeState;
  if (freeCity) extraFields.learntech_city = freeCity;

  const extraContextParts = [];
  if (countryCode !== "IN" && input.mobileNumber && String(input.mobileNumber).trim()) {
    extraContextParts.push(`Mobile: ${String(input.mobileNumber).trim()}`);
  }
  if (input.bankName && String(input.bankName).trim()) {
    extraContextParts.push(`Bank: ${String(input.bankName).trim()}`);
  }
  if (input.preferredCountry && String(input.preferredCountry).trim()) {
    extraContextParts.push(`Country: ${String(input.preferredCountry).trim()}`);
  }

  const trimmedNotes =
    input.notes && String(input.notes).trim()
      ? String(input.notes).trim()
      : "";
  const combinedMessage = [trimmedNotes, ...extraContextParts]
    .filter(Boolean)
    .join(" | ");

  if (combinedMessage) {
    extraFields.learntech_message = combinedMessage;
    extraFields.learntech_note = combinedMessage;
  } else if (resolvedSpecialization || freeCampus || freeCourse) {
    const noteParts = [freeCampus, freeCourse].filter(Boolean);
    if (noteParts.length > 0) {
      extraFields.learntech_note = noteParts.join(" | ");
    }
  }

  if (input.neetRank && String(input.neetRank).trim()) {
    const neetVal = String(input.neetRank).trim();
    extraFields.learntech_neet_score = neetVal;
    extraFields.learntech_neet_rank = neetVal;
  }
  if (input.gender && String(input.gender).trim()) {
    extraFields.learntech_gender = String(input.gender).trim();
  }
  if (input.currentQualification && String(input.currentQualification).trim()) {
    extraFields.learntech_current_educational_status = String(
      input.currentQualification
    ).trim();
  }
  if (input.admissionsProcessPlan && String(input.admissionsProcessPlan).trim()) {
    extraFields.learntech_admissions_process_plan = String(
      input.admissionsProcessPlan
    ).trim();
  }
  const sourceCampaign =
    utmCampaign ||
    (input.sourceCampaign && String(input.sourceCampaign).trim()) ||
    (utmSource && String(utmSource).trim());
  if (sourceCampaign) {
    extraFields.learntech_source_campaign = String(sourceCampaign).trim();
  }
  const leadSource =
    (utmSource && String(utmSource).trim()) ||
    (input.sourceCampaign && String(input.sourceCampaign).trim());
  if (leadSource) {
    extraFields.learntech_source = leadSource;
  }

  if (Object.keys(extraFields).length > 0) {
    payload.extra_fields = extraFields;
  }

  return { valid: true, payload };
}

async function getAccessToken(forceRefresh = false) {
  if (
    !forceRefresh &&
    cachedToken &&
    Date.now() < tokenExpiresAt - TOKEN_REFRESH_BUFFER_MS
  ) {
    return cachedToken;
  }

  if (inFlightTokenPromise) {
    return inFlightTokenPromise;
  }

  const { tokenUrl, clientId, clientSecret } = getConfig();
  if (!clientId || !clientSecret) {
    throw new Error(
      "Headstart credentials missing: set HEADSTART_CLIENT_ID and HEADSTART_CLIENT_SECRET"
    );
  }

  inFlightTokenPromise = (async () => {
    const response = await axios.post(
      tokenUrl,
      {
        grant_type: "client_credentials",
        client_id: clientId,
        client_secret: clientSecret,
      },
      {
        headers: { "Content-Type": "application/json" },
        timeout: REQUEST_TIMEOUT_MS,
      }
    );

    const data = response.data || {};
    if (!data.access_token) {
      throw new Error("Headstart token response missing access_token");
    }

    cachedToken = data.access_token;
    const expiresInSec = Number(data.expires_in) || 3600;
    tokenExpiresAt = Date.now() + expiresInSec * 1000;
    return cachedToken;
  })();

  try {
    return await inFlightTokenPromise;
  } finally {
    inFlightTokenPromise = null;
  }
}

async function sendLeadRequest(
  payload,
  { retriedAuth = false, attempt5xx = 0 } = {}
) {
  const { leadsUrl } = getConfig();
  const token = await getAccessToken(retriedAuth);

  try {
    const response = await axios.post(leadsUrl, payload, {
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      timeout: REQUEST_TIMEOUT_MS,
      validateStatus: () => true,
    });

    const { status, data } = response;

    if (status === 401 && !retriedAuth) {
      cachedToken = null;
      tokenExpiresAt = 0;
      return sendLeadRequest(payload, { retriedAuth: true, attempt5xx });
    }

    if (status >= 500 && attempt5xx < MAX_5XX_RETRIES) {
      await sleep(500 * (attempt5xx + 1));
      return sendLeadRequest(payload, {
        retriedAuth,
        attempt5xx: attempt5xx + 1,
      });
    }

    if (status === 200 || status === 201) {
      console.log(
        `[Headstart CRM] Lead pushed: status=${data?.status} lead_id=${data?.lead_id} request_id=${data?.request_id}`,
        data?.warnings ? { warnings: data.warnings } : ""
      );
      return { ok: true, httpStatus: status, data };
    }

    console.error(
      `[Headstart CRM] Lead rejected (HTTP ${status}): request_id=${data?.request_id || "n/a"}`,
      JSON.stringify(data)
    );
    return { ok: false, httpStatus: status, data };
  } catch (error) {
    if (attempt5xx < MAX_5XX_RETRIES) {
      await sleep(500 * (attempt5xx + 1));
      return sendLeadRequest(payload, {
        retriedAuth,
        attempt5xx: attempt5xx + 1,
      });
    }
    console.error("[Headstart CRM] Request error:", error.message || error);
    return { ok: false, error: error.message || String(error) };
  }
}

async function pushLeadToHeadstart(input) {
  try {
    const built = buildLeadPayload(input);
    if (!built.valid) {
      console.warn("[Headstart CRM] Skipping lead:", built.reason);
      return { ok: false, skipped: true, reason: built.reason };
    }

    return await sendLeadRequest(built.payload);
  } catch (error) {
    console.error("[Headstart CRM] Unexpected error:", error.message || error);
    return { ok: false, error: error.message || String(error) };
  }
}

module.exports = {
  pushLeadToHeadstart,
  getAccessToken,
  buildLeadPayload,
  normalizeMobileNumber,
  inferCountryCode,
};
