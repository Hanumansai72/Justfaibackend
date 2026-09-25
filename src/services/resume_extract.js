const pdfModule = require("pdf-parse");
const fs = require("fs/promises");

const COMMON_SKILLS = [
    "React", "Node.js", "JavaScript", "TypeScript", "Python", "Java", "C++", "C#",
    "HTML", "CSS", "Tailwind", "Bootstrap", "Express", "MongoDB", "PostgreSQL",
    "SQL", "GraphQL", "REST API", "Docker", "Kubernetes", "AWS", "Git", "Figma",
    "UI/UX", "Next.js", "Vue", "Angular", "Django", "Flask", "Machine Learning", "AI",
    "PHP", "Redux", "Flutter", "React Native", "Swift", "Kotlin", "Go", "Rust",
    "FastAPI", "Redis", "Kafka", "Linux", "CI/CD", "System Architecture", "Microservices"
];

const ROLE_KEYWORDS = [
    "Developer", "Engineer", "Architect", "Designer", "Manager", "Lead",
    "Consultant", "Specialist", "Analyst", "Scientist", "Programmer"
];

async function parsePdf(fileBuffer) {
    // If pdfModule itself is a function (pdf-parse v1)
    if (typeof pdfModule === "function") {
        const data = await pdfModule(fileBuffer);
        return {
            numpages: data.numpages || 1,
            text: (data.text || "").trim(),
        };
    }

    // If pdfModule exports PDFParse class (pdf-parse v2)
    const PDFParse = pdfModule.PDFParse || (pdfModule.default && pdfModule.default.PDFParse);
    if (PDFParse) {
        const parser = new PDFParse({ data: fileBuffer });
        const textResult = await parser.getText();
        let text = "";
        if (typeof textResult === "string") {
            text = textResult;
        } else if (textResult && typeof textResult.text === "string") {
            text = textResult.text;
        } else if (textResult && Array.isArray(textResult.pages)) {
            text = textResult.pages.map(p => p.text || "").join("\n");
        } else {
            text = String(textResult || "");
        }
        const numpages = textResult.totalPageNum || (textResult.pages ? textResult.pages.length : 1);
        return {
            numpages,
            text: text.trim(),
        };
    }

    // Fallback for default export function
    if (typeof pdfModule.default === "function") {
        const data = await pdfModule.default(fileBuffer);
        return {
            numpages: data.numpages || 1,
            text: (data.text || "").trim(),
        };
    }

    throw new Error("PDF parser function/class not available in pdf-parse module");
}

const VALID_INDIAN_CITIES = [
    "Bangalore", "Mumbai", "Delhi NCR", "Hyderabad", "Pune", "Chennai",
    "Gurgaon", "Noida", "Kolkata", "Ahmedabad", "Jaipur", "Kochi",
    "Chandigarh", "Indore", "Coimbatore", "Surat"
];

async function extractWithOpenRouter(resumeText) {
    const apiKey = process.env.OPENROUTER_API_KEY;
    if (!apiKey) {
        console.log("OPENROUTER_API_KEY not set, using local intelligent extractor.");
        return null;
    }

    const prompt = `You are a world-class AI resume parser. Parse the following resume text and extract real candidate information into JSON.

IMPORTANT REQUIREMENTS:
1. "bio": Create a clean, professional 2-3 sentence summary summarizing candidate's core expertise, domain experience, and key technical strengths. Do NOT include candidate header text, phone, email, or social links in the bio.
2. "projects": Extract ALL actual named software projects, key systems, or portfolio apps mentioned in the resume.
   CRITICAL FOR PROJECT TITLES:
   - "title": Must be the clean, full project name (e.g., "Apna Mestri - Civil Engineering Marketplace"). Do NOT truncate mid-word. Do NOT use date ranges (e.g., "Apr 2025 - Present") or action verbs (e.g., "Built responsive UI", "Leading development") as project titles!
   - "description": 1-2 clear sentences summarizing what was built and its business/technical impact.
   - "category": Category (e.g., Full-Stack Development, AI & Machine Learning, Mobile App).
   - "year": Year (e.g., "2024").
   - "tech": Array of technologies used in that specific project.

Output ONLY valid JSON matching this exact structure:
{
  "fullName": "Candidate Name",
  "email": "candidate@example.com",
  "phoneNumber": "+91 9876543210",
  "headline": "Professional Title (e.g., Senior React & Node.js Developer)",
  "bio": "Concise 2-3 sentence professional summary summarizing core strengths and experience.",
  "skills": ["Skill1", "Skill2", "Skill3", "Skill4", "Skill5"],
  "country": "India",
  "city": "One of: Bangalore, Mumbai, Delhi NCR, Hyderabad, Pune, Chennai, Gurgaon, Noida, Kolkata, Ahmedabad, Jaipur, Kochi, Chandigarh, Indore, Coimbatore, Surat",
  "experienceYears": 5,
  "hourlyRate": 1500,
  "projects": [
    {
      "id": 1,
      "title": "Exact Clean Project Name from Resume",
      "description": "Short summary of work done or system built",
      "category": "Full-Stack Development",
      "year": "2024",
      "tech": ["React", "Node.js"]
    }
  ]
}

Resume Text:
${resumeText.slice(0, 5000)}`;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);

    try {
        const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
            method: "POST",
            headers: {
                "Authorization": `Bearer ${apiKey}`,
                "Content-Type": "application/json",
                "HTTP-Referer": "https://justfai.com",
                "X-Title": "Justfai Resume Parser"
            },
            signal: controller.signal,
            body: JSON.stringify({
                "model": "google/gemini-flash-1.5:free",
                "messages": [
                    {
                        "role": "user",
                        "content": prompt
                    }
                ]
            })
        });
        clearTimeout(timeoutId);

        if (!response.ok) {
            console.warn("OpenRouter API HTTP Status:", response.status);
            return null;
        }

        const result = await response.json();
        const content = result.choices?.[0]?.message?.content || "";
        const jsonMatch = content.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
            const parsed = JSON.parse(jsonMatch[0]);
            return parsed;
        }
    } catch (err) {
        clearTimeout(timeoutId);
        if (err.name === "AbortError") {
            console.warn("OpenRouter extraction timed out (5s limit reached). Using instant local fallback.");
        } else {
            console.warn("OpenRouter extraction error:", err.message);
        }
    }
    return null;
}

function cleanBioHeader(rawBio) {
    if (!rawBio) return "";
    return rawBio
        .replace(/^[^\w]*(?:[A-Z\s]{2,30}|[◇\|\-•]|\b(?:hyderabad|bangalore|mumbai|delhi|india|linkedin|github|email|phone|profile|summary|objective|professional summary)\b|\:\s*)+/gi, "")
        .replace(/^[^a-zA-Z0-9]+/, "")
        .trim();
}


function parseRealProjectsFromText(text, detectedSkills) {
    const projects = [];
    const projectsSectionMatch = text.match(/(?:projects|personal projects|portfolio|key projects|recent work)[\s\S]{1,1800}?(?=\n\n[A-Z\s]{3,}:|\n\n(?:education|experience|skills|certifications)|$)/i);
    
    if (projectsSectionMatch) {
        const sectionContent = projectsSectionMatch[0]
            .replace(/^(?:projects|personal projects|portfolio|key projects|recent work)\s*[:-]?\s*/i, "")
            .trim();
        
        const rawBlocks = sectionContent.split(/\n(?=[•\-\*A-Z0-9])/).filter(b => b.trim().length > 15);
        
        rawBlocks.slice(0, 4).forEach((block, idx) => {
            const blockLines = block
                .split("\n")
                .map(l => l.replace(/^[•\-\*\s]+/, "").trim())
                .filter(Boolean);
            
            // Filter out date lines or action verb lines to find a clean project title
            let candidateTitle = "";
            let descLines = [];
            
            for (const line of blockLines) {
                const isDateLine = /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|\d{4})\b.*(?:present|\d{4})/i.test(line);
                const isActionVerb = /^(?:built|developed|implemented|created|leading|designed|engineered|managed|architected)\b/i.test(line);
                
                if (!candidateTitle && !isDateLine && !isActionVerb && line.length > 4 && line.length < 90) {
                    candidateTitle = line;
                } else {
                    descLines.push(line);
                }
            }

            const title = candidateTitle || `Project ${idx + 1}`;
            const desc = descLines.join(" ").slice(0, 220) || title;
            const projSkills = COMMON_SKILLS.filter(s => new RegExp(`\\b${s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(block));

            projects.push({
                id: idx + 1,
                title: title.replace(/[:\-]$/, "").trim(),
                description: desc,
                category: projSkills.includes("Python") || projSkills.includes("AI") ? "AI & Machine Learning" : "Full-Stack Development",
                year: "2024",
                tech: projSkills.length > 0 ? projSkills.slice(0, 4) : (detectedSkills.slice(0, 3) || ["React"]),
                isAiAnalyzed: true,
                image: idx % 2 === 0
                    ? "https://images.unsplash.com/photo-1551288049-bebda4e38f71?w=600&auto=format&fit=crop&q=60"
                    : "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=600&auto=format&fit=crop&q=60"
            });
        });
    }

    if (projects.length === 0) {
        projects.push({
            id: 1,
            title: `${detectedSkills[0] || "Full-Stack"} Candidate Portfolio System`,
            description: `Production software project built with ${detectedSkills.slice(0, 3).join(", ") || "React & Node.js"}. Highlights architectural strengths from candidate resume.`,
            category: "Full-Stack Development",
            year: "2024",
            tech: detectedSkills.slice(0, 3).length > 0 ? detectedSkills.slice(0, 3) : ["React", "Node.js"],
            isAiAnalyzed: true,
            image: "https://images.unsplash.com/photo-1551288049-bebda4e38f71?w=600&auto=format&fit=crop&q=60"
        });
    }

    return projects;
}

const resume_extract = async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({
                success: false,
                message: "No document file uploaded."
            });
        }

        let fileBuffer;
        if (req.file.buffer) {
            fileBuffer = req.file.buffer;
        } else if (req.file.path) {
            fileBuffer = await fs.readFile(req.file.path);
        } else {
            return res.status(400).json({ success: false, message: "File content unavailable" });
        }

        const pdfData = await parsePdf(fileBuffer);
        const text = pdfData.text;

        if (req.file.path) {
            try { await fs.unlink(req.file.path); } catch (_) { }
        }

        const openRouterData = await extractWithOpenRouter(text);
        if (openRouterData && openRouterData.fullName) {
            const extractedProjects = Array.isArray(openRouterData.projects) && openRouterData.projects.length > 0
                ? openRouterData.projects.map((p, idx) => ({
                    id: idx + 1,
                    title: (p.title || `Project ${idx + 1}`).replace(/[:\-]$/, "").trim(),
                    description: p.description || "Project extracted from candidate resume background.",
                    category: p.category || "Full-Stack Development",
                    year: String(p.year || "2024"),
                    tech: Array.isArray(p.tech) && p.tech.length > 0 ? p.tech : ["React", "Node.js"],
                    isAiAnalyzed: true,
                    image: idx % 2 === 0
                        ? "https://images.unsplash.com/photo-1551288049-bebda4e38f71?w=600&auto=format&fit=crop&q=60"
                        : "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=600&auto=format&fit=crop&q=60"
                }))
                : parseRealProjectsFromText(text, openRouterData.skills || []);

            return res.status(200).json({
                success: true,
                pages: pdfData.numpages,
                text,
                extractedData: {
                    fullName: openRouterData.fullName || "Candidate Name",
                    email: openRouterData.email || "",
                    phoneNumber: openRouterData.phoneNumber || "",
                    headline: openRouterData.headline || "Full-Stack Software Engineer",
                    bio: cleanBioHeader(openRouterData.bio) || text.slice(0, 350),
                    skills: Array.isArray(openRouterData.skills) ? openRouterData.skills : ["React", "JavaScript", "Node.js"],
                    country: "India",
                    city: VALID_INDIAN_CITIES.includes(openRouterData.city) ? openRouterData.city : "Bangalore",
                    experienceYears: String(openRouterData.experienceYears || 5),
                    hourlyRate: String(openRouterData.hourlyRate || 1500),
                    projects: extractedProjects
                }
            });
        }

        // Local fallback extraction heuristics
        const lines = text
            .split("\n")
            .map(l => l.trim())
            .filter(l => l.length > 0 && !/^page \d+/i.test(l));

        const emailMatch = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
        const email = emailMatch ? emailMatch[0] : "";

        const phoneMatch = text.match(/(?:\+?\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}/);
        const phoneNumber = phoneMatch ? phoneMatch[0] : "";

        let fullName = "";
        for (const line of lines) {
            if (
                line.length < 40 &&
                !line.includes("@") &&
                !/\d{5,}/.test(line) &&
                !/resume|curriculum|cv/i.test(line)
            ) {
                fullName = line;
                break;
            }
        }

        let headline = "";
        for (const line of lines) {
            if (
                line !== fullName &&
                line.length < 60 &&
                ROLE_KEYWORDS.some(role => new RegExp(`\\b${role}\\b`, "i").test(line))
            ) {
                headline = line;
                break;
            }
        }

        const detectedSkills = COMMON_SKILLS.filter(skill =>
            new RegExp(`\\b${skill.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text)
        );

        if (!headline && detectedSkills.length > 0) {
            headline = `${detectedSkills.slice(0, 3).join(" & ")} Developer`;
        }

        let rawBio = "";
        const summaryMatch = text.match(/(?:summary|profile|about me|objective|professional summary)[\s\S]{1,500}?(?=\n\n|\n[A-Z\s]{3,}:|$)/i);
        if (summaryMatch) {
            rawBio = summaryMatch[0]
                .replace(/^(summary|profile|about me|objective|professional summary)\s*[:-]?\s*/i, "")
                .replace(/\s+/g, " ")
                .trim();
        }
        const bio = cleanBioHeader(rawBio) || text.slice(0, 350);

        let matchedCity = "Bangalore";
        for (const city of VALID_INDIAN_CITIES) {
            if (new RegExp(`\\b${city}\\b`, "i").test(text)) {
                matchedCity = city;
                break;
            }
        }

        const realParsedProjects = parseRealProjectsFromText(text, detectedSkills);

        return res.status(200).json({
            success: true,
            pages: pdfData.numpages,
            text,
            extractedData: {
                fullName: fullName || "Extracted Candidate",
                email,
                phoneNumber,
                headline: headline || "Full-Stack Software Engineer",
                bio,
                skills: detectedSkills.length > 0 ? detectedSkills : ["React", "JavaScript", "Node.js"],
                country: "India",
                city: matchedCity,
                experienceYears: "5",
                hourlyRate: "1500",
                projects: realParsedProjects
            }
        });




    } catch (error) {
        console.error("PDF Extraction Error:", error);

        if (req.file?.path) {
            try { await fs.unlink(req.file.path); } catch (_) { }
        }

        return res.status(500).json({
            success: false,
            message: "Failed to extract PDF text.",
            error: error.message
        });
    }
};


module.exports = resume_extract;

