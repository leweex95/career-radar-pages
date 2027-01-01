/* Conservative browser-side extraction that mirrors the private Python schema. */
const SKILLS = [
  ["AI and machine learning", /\b(?:artificial intelligence|machine learning|\bAI\b|\bML\b|LLMs?|generative AI|RAG)\b/i],
  ["Product management", /\bproduct (?:management|manager|owner|strategy|roadmap|discovery)\b/i],
  ["Data analysis", /\b(?:SQL|analytics|data analysis|experimentation|A\/B tests?)\b/i],
  ["Programming and software systems", /\b(?:Python|Java|TypeScript|software engineering|API design|distributed systems)\b/i],
  ["Cloud and infrastructure", /\b(?:AWS|Azure|GCP|Kubernetes|Terraform|MLOps|DevOps)\b/i],
  ["Security and governance", /\b(?:security|privacy|compliance|AI governance|data governance)\b/i],
  ["Design and research", /\b(?:UX|user research|usability|service design|product design)\b/i],
];
const GROUPS = [
  ["management_leadership", /\b(?:managed\s+(?:a\s+)?(?:team|people|employees|staff|direct reports|department|group)|managed\s+\d+\s+(?:people|employees|direct reports)|mentored|hired|supervised\s+(?:a\s+)?(?:team|people|employees|staff|direct reports)|people manager|direct reports|built a team|line.manager)\b/i],
  ["product_business", /\b(?:roadmap|product strategy|launched|prioriti[sz]|revenue|go.to.market|customer discovery|product vision)\b/i],
  ["achievements", /\b(?:increased|reduced|improved|delivered|launched|grew|saved|scaled|built)\b/i],
  ["industry_domains", /\b(?:healthcare|fintech|financial services|e.commerce|SaaS|education technology|manufacturing|insurance|telecommunications)\b/i],
  ["education", /\b(?:bachelor|master|ph\.?d|doctorate|university|degree)\b/i],
  ["certifications", /\b(?:certified|certification|PMP|PSM|CSPO|AWS Certified|Google Cloud Certified)\b/i],
  ["languages", /\b(?:English|Hungarian|German|French|Spanish|Italian|Polish|Dutch|Portuguese|Swedish|Danish|Norwegian|Finnish|Czech|Romanian)\b/i],
];
const ROLE_FAMILIES = [
  ["ai_product_management", /\b(?:AI|machine learning|LLM|generative AI)\b[^.!?\n]{0,80}\bproduct\s+(?:manager|management|owner|roadmap|strategy|discovery|vision)\b|\bproduct\s+(?:manager|management|owner|roadmap|strategy|discovery|vision)\b[^.!?\n]{0,80}\b(?:AI|machine learning|LLM|generative AI)\b/i],
  ["product_management", /\b(?:product manager|product owner|product strategy|product roadmap|product discovery)\b/i],
  ["applied_ai_ml", /\b(?:machine learning engineer|AI engineer|applied scientist|model training|ML platform|LLM infrastructure|computer vision engineer)\b/i],
  ["software_engineering", /\b(?:software engineer|software development|API design|backend|frontend|distributed systems)\b/i],
  ["data_analytics", /\b(?:data analyst|data scientist|analytics engineer|data engineer|data analysis|business intelligence)\b/i],
  ["solutions_architecture", /\b(?:solutions architect|solutions? architecture|technical pre.sales|implementation architecture)\b/i],
  ["design_research", /\b(?:UX|user research|usability|product design|service design)\b/i],
  ["program_delivery", /\b(?:program manager|programme manager|program management|programme management|project manager|delivery lead|portfolio management)\b/i],
  ["security_governance", /\b(?:security|privacy|compliance|AI governance|data governance)\b/i],
  ["sales_customer_success", /\b(?:sales|account executive|customer success|customer onboarding|solutions consultant)\b/i],
  ["operations", /\b(?:business operations|product operations|operations manager|process improvement)\b/i],
  ["finance_hr", /\b(?:financial analyst|accountant|controller|human resources|talent acquisition|payroll)\b/i],
];
const TEAM_SIZE = /\b(?:team|group)\s+of\s+(\d{1,5})\b/i;
const TEAM_LEADERSHIP = /\b(?:led|managed|directed|supervised|oversaw|built|grew|headed)\b/i;
const DIRECT_REPORTS = /\b(?:(?:managed|supervised|led|had|mentored)\s+)?(\d{1,5})\s+direct reports\b/i;
const ORG_SCOPE = /\b(?:organization.wide|organi[sz]ation.wide|multiple teams|across teams|global team|regional team|across regions|direct reports|people manager)\b/i;
const NEGATION = /\b(?:no|not|never|without|lack(?:s|ed)?|don't|do not|doesn't|does not|haven't|hasn't|has not|isn't|is not|wasn't|were not)\b/i;
const LEARNING = /\b(?:learning|studying|currently study|coursework|taking a course|beginner|novice|new to|not yet proficient)\b/i;
const PERSONAL_WORK = /\b(?:personal|side|hobby|volunteer|open.source)\s+(?:side\s+)?(?:project|work|application|tool)\b|\bpersonal project\b/i;
const CANDIDATE_SKILL_CUE = /\b(?:experience|proficien(?:t|cy)|knowledge|expertise|ability|skilled|familiar|required|must|need to|preferred|nice to have|bonus|ideally|you (?:will|should|must)|strong (?:in|with)|hands.on|build|develop|implement|deploy|configure|administer|operate|maintain|design)\b/i;
const MEASURED_OUTCOME = /(?:[$€£]\s*)?\d[\d,.]*\s*(?:%|x\b|users?\b|customers?\b|people\b|employees\b|teams?\b|hours?\b|days?\b|weeks?\b|months?\b|years?\b|million\b|billion\b)/i;
const DATE_RANGE = /(?:(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+)?((?:19|20)\d{2})\s*(?:-|–|—|to)\s*(present|current|now|(?:(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+)?((?:19|20)\d{2}))/i;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const EXPERIENCE_SECTIONS = new Set(["experience", "work experience", "professional experience", "employment history", "career history", "employment", "work history", "professional history", "career experience"]);
const HEADINGS = new Set([...EXPERIENCE_SECTIONS, "skills", "technical skills", "education", "certifications", "languages", "projects", "about", "summary", "academic background", "qualifications", "personal projects", "interests", "professional summary"]);
const TITLE_ONLY = /^(?:(?:chief|vp|vice president|head|director|principal|staff|lead|senior|junior|associate|assistant)\s+)*(?:ai\s+)?(?:product|program|project|engineering|data|marketing|sales|operations|design|research)\s+(?:manager|management|owner|lead|director|engineer|analyst|designer|researcher|consultant|specialist|executive)$/i;

// A dated standalone role must look like an occupation, not a bullet
// or a school degree. Require the exact supported dates; an open "2025 -"
// alone is not proof of present employment.
const ROLE_HEADER = /^(?:(?:senior|junior|lead|staff|principal|head of|chief|group|technical|associate)\s+)*(?=.{3,160}$)(?:[A-Za-z0-9/&+().'-]+\s+){0,9}(?:manager|owner|engineer|scientist|architect|analyst|consultant|lead|director|developer|specialist|researcher|officer|designer|accountant|coordinator|executive)(?:\s*[/&]\s*[A-Za-z0-9 /&+().'-]+)?$/i;
const RESPONSIBILITY_START = /^(?:led|managed|built|worked|owned|developed|implemented|delivered|driving|drove|designed|responsible|supported|created|improved|reduced|increased|collaborated|directed|supervised|oversaw|maintained|automated)\b/i;
const headingOf = line => line.replace(/^[#: ]+|[#: ]+$/g, "").trim().toLowerCase();
const roleHeader = line => {
  const title = line.trim().split(/\s+(?:at|@|\|)\s+/i)[0];
  return ROLE_HEADER.test(title) && !RESPONSIBILITY_START.test(title);
};
const allowedRoleSection = row => EXPERIENCE_SECTIONS.has(row.section) || row.section === "profile and other evidence";
const rowProof = row => evidence(row.source, row.label, row.section, row.line);

const evidence = (source, label, section, quote) => ({ source, source_label: label, section, quote: quote.slice(0, 3000) });
const claim = (statement, proof, basis = "documented") => ({ statement: statement.slice(0, 500), basis, evidence: [proof], confidence: basis === "documented" ? "high" : "medium" });
const monthIndex = (year, month) => year * 12 + month - 1;

function negatedOrLearning(line, match) {
  const prefix = line.slice(Math.max(0, match.index - 70), match.index);
  const suffix = line.slice(match.index + match[0].length, match.index + match[0].length + 40);
  const words = prefix.match(/\b\w+\b/g) || [];
  return NEGATION.test(words.slice(-7).join(" ")) || LEARNING.test(`${prefix} ${suffix}`);
}

function candidateSkillSupported(pattern, line) {
  const match = pattern.exec(line);
  if (!match) return false;
  return CANDIDATE_SKILL_CUE.test(line.slice(Math.max(0, match.index - 90), match.index + match[0].length + 90));
}

function parseMonth(month, endDate = false) {
  return month ? MONTHS.indexOf(month.slice(0, 3).toLowerCase()) + 1 : endDate ? 12 : 1;
}

function uniqueClaims(values) {
  return [...new Map(values.map(value => [value.statement.toLowerCase(), value])).values()];
}

function unionMonths(intervals) {
  const rows = intervals.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const [start, end] of rows) {
    const tail = merged.at(-1);
    if (tail && start <= tail[1] + 1) tail[1] = Math.max(tail[1], end);
    else merged.push([start, end]);
  }
  return merged.reduce((sum, [start, end]) => sum + end - start + 1, 0);
}

export function extractCandidateProfile({ cvText = "", linkedinText = "", manualText = "", targets, filename = "CV", existing = null, profileId = null } = {}) {
  const sections = [];
  for (const [source, label, text] of [["cv", filename || "CV", cvText], ["linkedin", "LinkedIn profile", linkedinText], ["manual", "Additional career text", manualText]]) {
    let section = "profile and other evidence";
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim().replace(/^[•*\-]\s*/, "").replace(/[\t\u00a0 ]+/g, " ");
      if (!line) continue;
      const heading = line.replace(/^[#: ]+|[#: ]+$/g, "").toLowerCase();
      if (HEADINGS.has(heading)) section = heading;
      sections.push({ source, label, section, line });
    }
  }

  const experience = [];
  let current = null, lastHeader = -1;
  for (let i = 0; i < sections.length; i++) {
    const row = sections[i], heading = headingOf(row.line);
    if (HEADINGS.has(heading) || (i > 0 && sections[i-1].source !== row.source)) current = null;
    if (HEADINGS.has(heading)) { lastHeader = -1; continue; }
    const match = row.line.match(DATE_RANGE);
    if (match && allowedRoleSection(row)) {
      const startMonth = parseMonth(match[1]);
      const startYear = Number(match[2]);
      const isCurrent = /^(present|current|now)$/i.test(match[3]);
      const endMonth = isCurrent ? null : parseMonth(match[4], true);
      const endYear = isCurrent ? null : Number(match[5]);
      if (!isCurrent && monthIndex(endYear, endMonth) < monthIndex(startYear, startMonth)) continue;
      const before = row.line.slice(0, match.index).trim().replace(/[ ,|–—-]+$/, "");
      const after = row.line.slice(match.index + match[0].length).trim().replace(/^[ ,|–—-]+/, "");
      let title = before || after, employer = null, proofs = [rowProof(row)], headerIndex = i;
      // LinkedIn/PDF commonly has title, employer and date on separate lines.
      if (!title) {
        for (let j = i-1; j >= Math.max(0, i-2); j--) {
          const prior = sections[j];
          if (prior.source !== row.source || prior.section !== row.section || HEADINGS.has(headingOf(prior.line))) break;
          if (!roleHeader(prior.line)) continue;
          title = prior.line;
          headerIndex = j;
          proofs = [rowProof(prior), rowProof(row)];
          if (j === i-2 && !RESPONSIBILITY_START.test(sections[j+1].line) && !DATE_RANGE.test(sections[j+1].line)) {
            employer = sections[j+1].line.slice(0, 255);
            proofs.splice(1, 0, rowProof(sections[j+1]));
          }
          break;
        }
      }
      const employerMatch = title.match(/^(.+?)\s+(?:at|@|\|)\s+(.+)$/i);
      if (employerMatch) [, title, employer] = employerMatch;
      // Outside an explicit work section require a strong title signal.
      // Within a work section retain the previous supported inline format.
      if (!title || RESPONSIBILITY_START.test(title) ||
          (!EXPERIENCE_SECTIONS.has(row.section) && !roleHeader(title)) ||
          (headerIndex < i && headerIndex <= lastHeader)) continue;
      if (current && headerIndex < i) current.responsibilities = current.responsibilities.filter(
        item => !proofs.some(proof => proof.quote === item.evidence[0]?.quote));
      current = {
        title: title.slice(0, 255), employer: employer?.slice(0, 255) || null, start_month: startMonth, start_year: startYear,
        end_month: endMonth, end_year: endYear, current: isCurrent, responsibilities: [],
        evidence: proofs,
      };
      lastHeader = i;
      experience.push(current);
      continue;
    }
    if (allowedRoleSection(row) && current && !roleHeader(row.line) && !DATE_RANGE.test(row.line)) {
      current.responsibilities.push(claim(row.line, rowProof(row)));
    }
  }

  const mergedRoles = new Map();
  for (const role of experience) {
    const key = [role.title.toLowerCase().replace(/\W+/g, " ").trim(), role.start_year, role.start_month,
      role.end_year, role.end_month].join("|");
    const previousRole = mergedRoles.get(key);
    if (!previousRole) { mergedRoles.set(key, role); continue; }
    previousRole.evidence = [...new Map([...previousRole.evidence, ...role.evidence].map(item =>
      [`${item.source}|${item.source_label}|${item.quote}`, item])).values()];
    const responsibilities = new Map(previousRole.responsibilities.map(item => [item.statement.toLowerCase(), item]));
    for (const item of role.responsibilities) {
      const prior = responsibilities.get(item.statement.toLowerCase());
      if (prior) prior.evidence = [...new Map([...prior.evidence, ...item.evidence].map(proof =>
        [`${proof.source}|${proof.source_label}|${proof.quote}`, proof])).values()];
      else responsibilities.set(item.statement.toLowerCase(), item);
    }
    previousRole.responsibilities = [...responsibilities.values()];
  }
  experience.splice(0, experience.length, ...mergedRoles.values());

  const skills = [];
  const inferredSkills = [];
  const groups = Object.fromEntries(GROUPS.map(([name]) => [name, []]));
  const leadershipScope = [];
  for (const row of sections) {
    if (HEADINGS.has(row.line.trim().toLowerCase()) || DATE_RANGE.test(row.line) || TITLE_ONLY.test(row.line)) continue;
    const teamMatch = row.line.match(TEAM_SIZE);
    const directMatch = row.line.match(DIRECT_REPORTS);
    const teamSize = teamMatch && TEAM_LEADERSHIP.test(row.line.slice(0, teamMatch.index)) ? Number(teamMatch[1]) : null;
    const directReports = directMatch ? Number(directMatch[1]) : null;
    if (teamSize || directReports || (ORG_SCOPE.test(row.line) && TEAM_LEADERSHIP.test(row.line))) leadershipScope.push({
      team_size: teamSize,
      direct_reports: directReports,
      scope: row.line.slice(0, 500), evidence: [evidence(row.source, row.label, row.section, row.line)],
    });
    for (const [name, pattern] of SKILLS) {
      const match = pattern.exec(row.line);
      if (match && !negatedOrLearning(row.line, match)) {
        const proof = evidence(row.source, row.label, row.section, row.line);
        if (row.section === "projects" || PERSONAL_WORK.test(row.line)) {
          inferredSkills.push(claim(name, proof, "inferred"));
        } else skills.push(claim(name, proof));
      }
    }
    for (const [name, pattern] of GROUPS) {
      if (pattern.test(row.line)) groups[name].push(claim(row.line, evidence(row.source, row.label, row.section, row.line)));
    }
  }

  const competencyDurations = [];
  const now = new Date();
  for (const [name, pattern] of SKILLS) {
    const periods = [];
    const proofs = [];
    for (const role of experience) {
      const supported = role.responsibilities.filter(item => pattern.test(item.statement));
      if (!supported.length || !role.start_year) continue;
      const start = monthIndex(role.start_year, role.start_month || 1);
      if (!role.current && !role.end_year) continue;
      const end = role.current ? monthIndex(now.getUTCFullYear(), now.getUTCMonth() + 1)
        : monthIndex(role.end_year, role.end_month || 12);
      periods.push([start, end]);
      proofs.push(...supported.flatMap(item => item.evidence));
    }
    if (periods.length) competencyDurations.push({ competency: name, months: unionMonths(periods),
      evidence: [...new Map(proofs.map(item => [item.quote, item])).values()],
      duration_basis: "non_overlapping_documented_periods" });
  }
  for (const [family, pattern] of ROLE_FAMILIES) {
    const periods = [];
    const proofs = [];
    for (const role of experience) {
      const supported = role.responsibilities.filter(item => pattern.test(item.statement));
      if (!supported.length || !role.start_year) continue;
      const start = monthIndex(role.start_year, role.start_month || 1);
      if (!role.current && !role.end_year) continue;
      const end = role.current ? monthIndex(now.getUTCFullYear(), now.getUTCMonth() + 1)
        : monthIndex(role.end_year, role.end_month || 12);
      periods.push([start, end]);
      proofs.push(...supported.flatMap(item => item.evidence));
    }
    if (periods.length) competencyDurations.push({ competency: `role family: ${family}`, months: unionMonths(periods),
      evidence: [...new Map(proofs.map(item => [item.quote, item])).values()],
      duration_basis: "non_overlapping_documented_periods" });
  }

  const previous = existing || {};
  const preserveManual = name => [
    ...uniqueClaims(groups[name]),
    ...(previous[name] || []).filter(item => item.basis === "user_provided"),
  ];
  const prefs = previous.preferences || {};
  return {
    schema_version: 3,
    profile_id: previous.profile_id || profileId || crypto.randomUUID(),
    profile_name: previous.profile_name || "Candidate profile",
    profile_version: previous.profile_version || 1,
    created_at: previous.created_at || new Date().toISOString(),
    updated_at: new Date().toISOString(),
    experience: experience.length ? experience : previous.experience || [],
    experience_by_competency: competencyDurations,
    technical_skills: uniqueClaims([...skills, ...(previous.technical_skills || []).filter(item => item.basis === "user_provided")]),
    management_leadership: preserveManual("management_leadership"),
    leadership_scope: leadershipScope.length ? leadershipScope : previous.leadership_scope || [],
    product_business: preserveManual("product_business"),
    industry_domains: preserveManual("industry_domains"),
    achievements: preserveManual("achievements").map(item => {
      if (item.basis === "user_provided") return { ...item, metric_value: item.metric_value ?? null, metric_unit: item.metric_unit ?? null };
      const metric = item.statement.match(MEASURED_OUTCOME)?.[0]?.trim() || null;
      const unit = metric?.match(/(%|\bx\b|users?|customers?|people|employees|teams?|hours?|days?|weeks?|months?|years?|million|billion)\s*$/i)?.[1]?.toLowerCase()
        || (/^[$€£]/.test(metric || "") ? "currency" : null);
      return { ...item, metric_value: metric, metric_unit: unit };
    }),
    education: preserveManual("education"),
    certifications: preserveManual("certifications"),
    languages: preserveManual("languages"),
    inferred_competencies: uniqueClaims([...(previous.inferred_competencies || []).filter(item => item.basis === "user_provided"), ...inferredSkills]),
    preferences: {
      role_families: targets === undefined ? (prefs.role_families || []) : targets.split(/[,;\n]+/).map(x => x.trim()).filter(Boolean),
      seniority: prefs.seniority || [], industries: prefs.industries || [], responsibilities: prefs.responsibilities || [],
    },
    constraints: previous.constraints || {
      minimum_salary: null, salary_currency: null, locations: [], remote_eligibility: [],
      workplace_arrangements: [], contract_preferences: [],
    },
  };
}

export function validateCandidateProfile(value, expectedId = null) {
  const exact = (object, fields) => object && typeof object === "object" && !Array.isArray(object)
    && Object.keys(object).length === fields.length && fields.every(field => Object.hasOwn(object, field));
  const keys = ["schema_version", "profile_id", "profile_name", "profile_version", "created_at", "updated_at", "experience",
    "experience_by_competency", "technical_skills", "management_leadership", "leadership_scope", "product_business", "industry_domains", "achievements",
    "education", "certifications", "languages", "inferred_competencies", "preferences", "constraints"];
  if (!value || typeof value !== "object" || Array.isArray(value) || value.schema_version !== 3
      || Object.keys(value).some(key => !keys.includes(key)) || keys.some(key => !Object.hasOwn(value, key))
      || typeof value.profile_id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value.profile_id)
      || (expectedId && value.profile_id !== expectedId)
      || typeof value.profile_name !== "string" || !value.profile_name.trim() || value.profile_name.length > 100
      || !Number.isInteger(value.profile_version) || value.profile_version < 1
      || ![value.created_at, value.updated_at].every(item => item === null || typeof item === "string")
      || !Array.isArray(value.experience) || value.experience.length > 100
      || !Array.isArray(value.experience_by_competency) || value.experience_by_competency.length > 100
      || !value.preferences || !value.constraints) throw new Error("Review JSON does not match the candidate profile schema.");
  const validEvidence = proof => exact(proof, ["source", "source_label", "section", "quote"])
    && ["cv", "linkedin", "manual"].includes(proof.source)
    && typeof proof.source_label === "string" && proof.source_label.trim().length > 0 && proof.source_label.length <= 255
    && (proof.section === null || typeof proof.section === "string" && proof.section.length <= 120)
    && typeof proof.quote === "string" && proof.quote.trim().length > 0 && proof.quote.length <= 3000;
  const validClaim = (item, achievement = false) => exact(item, achievement
    ? ["statement", "basis", "evidence", "confidence", "metric_value", "metric_unit"]
    : ["statement", "basis", "evidence", "confidence"])
    && typeof item.statement === "string" && item.statement.trim().length > 0
    && item.statement.length <= 500 && ["documented", "inferred", "user_provided"].includes(item.basis)
    && ["high", "medium", "low"].includes(item.confidence) && Array.isArray(item.evidence)
    && item.evidence.length > 0 && item.evidence.length <= 12 && item.evidence.every(validEvidence);
  const claims = ["technical_skills", "management_leadership", "product_business", "industry_domains", "achievements",
    "education", "certifications", "languages", "inferred_competencies"];
  const claimLimits = { technical_skills: 300, management_leadership: 100, product_business: 150, industry_domains: 100,
    achievements: 150, education: 50, certifications: 100, languages: 50, inferred_competencies: 150 };
  for (const field of claims) {
    if (!Array.isArray(value[field]) || value[field].length > claimLimits[field] || value[field].some(item =>
      !validClaim(item, field === "achievements"))) {
      throw new Error(`Review JSON has invalid or unsupported evidence in ${field.replaceAll("_", " ")}.`);
    }
  }
  if (value.achievements.some(item => !exact(item, ["statement", "basis", "evidence", "confidence", "metric_value", "metric_unit"])
      || item.metric_value !== null && (typeof item.metric_value !== "string" || item.metric_value.length > 80)
      || item.metric_unit !== null && (typeof item.metric_unit !== "string" || item.metric_unit.length > 40)))
    throw new Error("Review JSON contains an invalid measured achievement.");
  for (const role of value.experience) {
    if (!exact(role, ["title", "employer", "start_month", "start_year", "end_month", "end_year", "current", "responsibilities", "evidence"])
        || typeof role.title !== "string" || !role.title.trim() || !Array.isArray(role.evidence) || !role.evidence.length
        || role.title.length > 255 || (role.employer !== null && (typeof role.employer !== "string" || role.employer.length > 255))
        || !Array.isArray(role.responsibilities) || role.responsibilities.length > 100 || !role.responsibilities.every(item => validClaim(item))
        || !role.evidence.every(validEvidence) || typeof role.current !== "boolean"
        || ![role.start_month, role.end_month].every(month => month === null || Number.isInteger(month) && month >= 1 && month <= 12)
        || ![role.start_year, role.end_year].every(year => year === null || Number.isInteger(year) && year >= 1900 && year <= 2200)
        || (role.start_month !== null && role.start_year === null) || (role.end_month !== null && role.end_year === null)
        || (role.start_year !== null && role.end_year !== null
          && (role.end_year < role.start_year || role.end_year === role.start_year && (role.end_month || 12) < (role.start_month || 1)))
        || role.current && (role.end_year !== null || role.end_month !== null)) throw new Error("Review JSON contains an invalid employment record.");
  }
  for (const item of value.experience_by_competency) {
    if (!exact(item, ["competency", "months", "evidence", "duration_basis"])
        || typeof item.competency !== "string" || !item.competency.trim() || item.competency.length > 120
        || !Number.isInteger(item.months) || item.months < 0 || item.months > 1200
        || item.duration_basis !== "non_overlapping_documented_periods" || !Array.isArray(item.evidence)
        || !item.evidence.length || !item.evidence.every(validEvidence)) throw new Error("Review JSON contains an invalid competency duration.");
  }
  if (!Array.isArray(value.leadership_scope) || value.leadership_scope.length > 100 || value.leadership_scope.some(item =>
    !exact(item, ["team_size", "direct_reports", "scope", "evidence"])
      || (item.team_size !== null && (!Number.isInteger(item.team_size) || item.team_size < 1 || item.team_size > 100000))
      || (item.direct_reports !== null && (!Number.isInteger(item.direct_reports) || item.direct_reports < 1 || item.direct_reports > 100000))
      || typeof item.scope !== "string" || !item.scope.trim() || item.scope.length > 500
      || !Array.isArray(item.evidence) || !item.evidence.length || item.evidence.length > 12 || !item.evidence.every(validEvidence)))
    throw new Error("Review JSON contains invalid team or organizational scope.");
  if (!exact(value.preferences, ["role_families", "seniority", "industries", "responsibilities"])
      || !exact(value.constraints, ["minimum_salary", "salary_currency", "locations", "remote_eligibility", "workplace_arrangements", "contract_preferences"]))
    throw new Error("Review JSON has unexpected preference or constraint fields.");
  const lists = [["role_families", 30], ["seniority", 20], ["industries", 30], ["responsibilities", 50]];
  if (lists.some(([key, limit]) => !Array.isArray(value.preferences[key]) || value.preferences[key].length > limit
      || value.preferences[key].some(item => typeof item !== "string" || !item.trim() || item.length > 120)))
    throw new Error("Review JSON contains invalid career preferences.");
  if (value.constraints.minimum_salary !== null && (typeof value.constraints.minimum_salary !== "string" || value.constraints.minimum_salary.length > 120)
      || value.constraints.salary_currency !== null && (typeof value.constraints.salary_currency !== "string" || value.constraints.salary_currency.length > 8)
      || !Array.isArray(value.constraints.locations) || value.constraints.locations.length > 50
      || !Array.isArray(value.constraints.remote_eligibility) || value.constraints.remote_eligibility.length > 50
      || !Array.isArray(value.constraints.workplace_arrangements) || value.constraints.workplace_arrangements.some(item => !["remote", "hybrid", "onsite"].includes(item))
      || !Array.isArray(value.constraints.contract_preferences) || value.constraints.contract_preferences.length > 20
      || ["locations", "remote_eligibility", "contract_preferences"].some(key =>
        value.constraints[key].some(item => typeof item !== "string" || !item.trim())))
    throw new Error("Review JSON contains invalid employment constraints.");
  return value;
}

export function renderCandidateReport(value) {
  const profile = validateCandidateProfile(value);
  const sections = [
    ["Professional strengths detected", profile.technical_skills], ["Leadership", profile.management_leadership],
    ["Product and business", profile.product_business], ["Industry and domain", profile.industry_domains],
    ["Achievements", profile.achievements], ["Education", profile.education],
    ["Certifications", profile.certifications], ["Languages", profile.languages],
    ["Inferred competencies (review)", profile.inferred_competencies],
  ];
  const lines = ["# Career qualifications analysis", "", "## Documented experience", ""];
  if (!profile.experience.length) lines.push("- No dated employment periods were confidently extracted.");
  for (const role of profile.experience) {
    const dates = role.start_year ? ` (${role.start_year}${role.current ? "–present" : role.end_year ? `–${role.end_year}` : ""})` : "";
    lines.push(`- **${role.title}**${role.employer ? ` at ${role.employer}` : ""}${dates}`);
    for (const responsibility of role.responsibilities) lines.push(`  - ${responsibility.statement}`);
  }
  for (const [heading, claims] of sections) {
    lines.push("", `## ${heading}`, "");
    if (!claims.length) lines.push("- Unknown / not extracted");
    for (const item of claims) lines.push(`- ${item.statement}`
      + (heading === "Achievements" && item.metric_value ? ` — measured outcome: ${item.metric_value}` : "")
      + ` — evidence: ${item.evidence[0]?.quote || "No evidence"}`);
  }
  lines.push("", "## Team and organizational scope", "");
  if (profile.leadership_scope.length) for (const item of profile.leadership_scope)
    lines.push(`- ${item.team_size ? `Team size ${item.team_size}; ` : ""}${item.direct_reports ? `Direct reports ${item.direct_reports}; ` : ""}${item.scope} — evidence: ${item.evidence[0].quote}`);
  else lines.push("- Unknown / not extracted");
  lines.push("", "## Experience duration by competency and role family", "");
  if (profile.experience_by_competency.length) for (const item of profile.experience_by_competency)
    lines.push(`- ${item.competency}: ${item.months} documented months`);
  else lines.push("- Unknown / not extracted");
  lines.push("", "## Career preferences", "", `- Role families: ${profile.preferences.role_families.join(", ") || "Not specified"}`,
    "", "## Employment constraints", "", `- Minimum salary: ${profile.constraints.minimum_salary || "Not specified"}`);
  for (const [source, heading] of [["cv", "CV evidence"], ["linkedin", "LinkedIn evidence"], ["manual", "Additional career text evidence"]]) {
    const claims = [...sections.flatMap(([, values]) => values), ...profile.experience.flatMap(role => role.responsibilities)];
    const quotes = [...new Set(claims.flatMap(item => item.evidence).filter(item => item.source === source).map(item => item.quote))];
    lines.push("", `## ${heading}`, "", ...(quotes.length ? quotes.map(quote => `- ${quote}`) : ["- No evidence from this source was extracted."]));
  }
  return `${lines.join("\n")}\n`;
}
