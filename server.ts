import express from "express";
import path from "path";
import dotenv from "dotenv";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";

// Load environment variables
dotenv.config();

// Helper to get or lazily initialize the Gemini client
let aiClient: any = null;
function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY" || apiKey.trim() === "") {
    return null;
  }
  if (!aiClient) {
    try {
      aiClient = new GoogleGenAI({
        apiKey: apiKey,
        httpOptions: {
          headers: {
            "User-Agent": "aistudio-build",
          },
        },
      });
    } catch (e) {
      console.error("Failed to initialize GoogleGenAI client:", e);
      return null;
    }
  }
  return aiClient;
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json());

  // API Endpoint: Academic Insights & AI Coaching recommendations
  app.post("/api/coach", async (req, res) => {
    const { studentProfile, marks, goals, studyPlanner } = req.body;

    const formattedProfile = studentProfile || { name: "Student", currentClass: "High School" };
    const formattedMarks = marks || [];
    const formattedGoals = goals || [];
    const formattedPlanner = studyPlanner || {};

    const ai = getGeminiClient();

    if (!ai) {
      // Robust offline / key-missing fallback advisor
      console.log("No valid GEMINI_API_KEY provided. Serving premium local insights analysis.");
      const advice = generateFallbackAdvice(formattedProfile, formattedMarks, formattedGoals, formattedPlanner);
      return res.json({
        success: true,
        isMock: true,
        message: advice,
      });
    }

    try {
      const prompt = `
You are the elite "Academic Insights Coach", an AI-powered academic advisor designed to provide premium-level, deeply personalized feedback, structured study plans, and topic-level recommendations to help a student succeed.

Student Profile:
- Name: ${formattedProfile.name}
- Academic Level/Grade: ${formattedProfile.currentClass || "Year 11"}
- Target Overall Goal: ${formattedProfile.targetAverage || "85"}%

Recorded Paper & Assignment Results (JSON):
${JSON.stringify(formattedMarks, null, 2)}

Student Goals & Milestones:
${JSON.stringify(formattedGoals, null, 2)}

Weekly Study Session Details (Timer/Pomodoro):
- Total study sessions logged: ${formattedPlanner.sessionsCount || 0}
- Study sessions list: ${JSON.stringify(formattedPlanner.history || [], null, 2)}

Perform a complete, detailed evaluation of the student's marks. Provide structured advice strictly in **Markdown format**. Do not output full HTML tags. Organize your coaching feedback into these clear, visually beautiful sections:

1. 📈 **Overall Performance Summary & Risk Level**: Briefly assess their current average compared to their targets. Provide a confidence rating and alert them of any urgent performance risks.
2. 🔬 **Subject-wise Strengths & Weaknesses**: Highlight which subjects and specific topic parameters (e.g. Mechanics vs Dynamics) they excel in and where they are dropping marks (refering to actual recorded papers or question level entries).
3. 📋 **Actionable Topic-level Study Plan**: Give a customized study roadmap. Prioritize 3 key topics they must study first to boost their overall average efficiently.
4. ⏱️ **Optimal Spaced Time & Pomodoro Allocation**: Suggest study hour distribution across classes based on active Pomodoro records.
5. 💡 **Pro Exam & High-Yield Preparation Strategies**: Specific tactics for pacing, exam stress, and section timing.

Keep the advice highly encouraging, realistic, clear, professional and directly referencing the subjects they are taking.
`;

      const response = await ai.models.generateContent({
        model: "gemini-3.5-flash",
        contents: prompt,
      });

      const messageContent = response.text || "I apologize, I processed your performance metrics but generated an empty guideline list. Focus on reviewing your weakest subjects.";
      return res.json({
        success: true,
        isMock: false,
        message: messageContent,
      });
    } catch (err: any) {
      console.error("Gemini API Error:", err);
      // Fallback on error
      const advice = generateFallbackAdvice(formattedProfile, formattedMarks, formattedGoals, formattedPlanner);
      return res.json({
        success: true,
        isMock: true,
        message: advice,
        error: err.message,
      });
    }
  });

  // Health check endpoint
  app.get("/api/health", (req, res) => {
    res.json({ status: "healthy", time: new Date().toISOString() });
  });

  // Static serving + Vite support
  if (process.env.NODE_ENV !== "production") {
    // Serve client files using Vite middleware in development
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    // Serve production static assets compiled inside /dist
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Academic Insights Full-Stack server running on Port ${PORT}`);
  });
}

// Helper to generate elegant fallback rule-based diagnostic dashboard advice
function generateFallbackAdvice(profile: any, marks: any[], goals: any[], planner: any) {
  const avg = marks.length > 0
    ? (marks.reduce((sum, m) => sum + (m.obtainedMarks / m.totalMarks) * 100, 0) / marks.length).toFixed(1)
    : "N/A";

  // Group marks by subject
  const subjectAverages: Record<string, { sumPct: number; count: number }> = {};
  marks.forEach((m) => {
    const sub = m.subject || "General";
    const pct = (m.obtainedMarks / m.totalMarks) * 100;
    if (!subjectAverages[sub]) {
      subjectAverages[sub] = { sumPct: 0, count: 0 };
    }
    subjectAverages[sub].sumPct += pct;
    subjectAverages[sub].count += 1;
  });

  const processedSubs = Object.entries(subjectAverages).map(([sub, data]) => ({
    subject: sub,
    avg: +(data.sumPct / data.count).toFixed(1),
  }));

  processedSubs.sort((a, b) => b.avg - a.avg);

  const strongSub = processedSubs.length > 0 ? processedSubs[0].subject : "N/A";
  const weakSub = processedSubs.length > 1 ? processedSubs[processedSubs.length - 1].subject : (processedSubs.length === 1 ? processedSubs[0].subject : "N/A");

  return `### 📈 Overall Performance Summary & Risk Level
Your calculated overall average is **${avg}%** (target: **${profile.targetAverage || "85"}%**). 
* **Confidence Rating:** ⭐⭐⭐⭐☆ (High based on ${marks.length} papers recorded)
* **Risk Status:** ${avg !== "N/A" && +avg < +(profile.targetAverage || 85) ? "⚠️ MODERATE RISK - Currently beneath target by " + (-(+avg - +(profile.targetAverage || 85))).toFixed(1) + "%" : "✅ EXCELLENT - Exceeding current targets!"}

---

### 🔬 Subject-wise Strengths & Weaknesses
* 🌟 **Primary Strength:** **${strongSub}** with an average of **${processedSubs.length > 0 ? processedSubs[0].avg : "N/A"}%**. Your concept retention and section pacing in this subject are superb. Keep practicing advanced challenges.
* ⚠️ **Area for Growth:** **${weakSub}** requires immediate strategic intervention, averaging **${processedSubs.length > 0 ? processedSubs[processedSubs.length - 1].avg : "N/A"}%**. Look at specific chapter breakdowns (particularly formulas, mechanics, and memory chapters).

---

### 📋 Actionable Topic-level Study Plan
To reach your target of **${profile.targetAverage || "85"}%** effectively, schedule your upcoming week as follows:
1. **Focus Subject (${weakSub}):** Allocate 4 study hours focusing directly on revision questions, textbook exercises, and past papers.
2. **Review Missed Sections:** Drill down into question-level analytics. Identify high-weight multi-part questions (e.g. Physics Section B) where you dropped details.
3. **Weekly Goal:** Complete 1 mock exam under real exam conditions (timed, no references) to build endurance.

---

### ⏱️ Optimal Spaced Time & Pomodoro Allocation
Based on your study logging history (${planner.sessionsCount || 0} Pomodoro sessions recorded):
- Allocate **40% of time** to standard active recall on ${weakSub}.
- Allocate **30% of time** to mock questions or quiz practice.
- Allocate **30% of time** to spaced repetition of high-yield flashcards.

*Note: For fully real-time AI modeling, configure your local GEMINI_API_KEY in the **Secrets** panel.*`;
}

startServer();
