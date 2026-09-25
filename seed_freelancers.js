const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const { connectDB } = require("./src/config/db");
const UserModel = require("./src/models/User.model");
const FreelancerModel = require("./src/models/Freelancer/Freelancer.model");

const sampleFreelancers = [
  {
    email: "elena.rostova@justfai.io",
    password: "Password123!",
    fullName: "Elena Rostova",
    profilePicture: "https://lh3.googleusercontent.com/aida-public/AB6AXuDTlk-_2wXNO_OFv5ouil-0SaBFAj_e5cgNooSy99rd0giSAb3yebG-OJhmLEPD1mVTv5T0rwNyxKUPs2ihA8r9SigrGfOZJvgpO8i0RghwFvY_jmGk_c2piYp260WBRTI9kx6GUNcd8j3i7So90EOwr8xU2bCYiXiWhGubUwGEnOIHjsASh6Zm9BKMgUZqIg_XwpaKROyQkW8HGUnhFiVpgzs267xf79FviKvjd7kvELs8ZaU-CmC5jlFLPNvPlAIe_JVQ_5O6WGs3",
    headline: "Senior Lead Product Designer & AI Systems Architect",
    bio: "Shipped AI-driven analytics dashboards using React & Figma. 8+ years designing high-retention enterprise web apps and data visualization workflows.",
    country: "United States",
    state: "California",
    city: "San Francisco",
    experienceYears: 8,
    hourlyRate: 120,
    availability: "AVAILABLE",
    employmentType: "FREELANCER",
    aiMatchScore: 96,
    profilePhoto: "https://lh3.googleusercontent.com/aida-public/AB6AXuDTlk-_2wXNO_OFv5ouil-0SaBFAj_e5cgNooSy99rd0giSAb3yebG-OJhmLEPD1mVTv5T0rwNyxKUPs2ihA8r9SigrGfOZJvgpO8i0RghwFvY_jmGk_c2piYp260WBRTI9kx6GUNcd8j3i7So90EOwr8xU2bCYiXiWhGubUwGEnOIHjsASh6Zm9BKMgUZqIg_XwpaKROyQkW8HGUnhFiVpgzs267xf79FviKvjd7kvELs8ZaU-CmC5jlFLPNvPlAIe_JVQ_5O6WGs3",
    skills: [
      { name: "React", years: 6, level: "EXPERT", verified: true },
      { name: "Tailwind CSS", years: 5, level: "EXPERT", verified: true },
      { name: "Figma", years: 8, level: "EXPERT", verified: true },
      { name: "Data Viz", years: 6, level: "ADVANCED", verified: true },
      { name: "UI/UX", years: 8, level: "EXPERT", verified: true },
      { name: "TypeScript", years: 4, level: "ADVANCED", verified: true },
    ],
    portfolio: [
      {
        title: "FinTech AI Analytics Dashboard",
        description: "Complete overhaul of an enterprise financial dashboard, introducing predictive AI modeling UI, real-time KPI graphs, and high-contrast dark theme.",
        projectUrl: "https://dashboard-demo.justfai.io",
        githubUrl: "https://github.com/justfai/fintech-dashboard",
        completionDate: new Date("2023-11-15"),
        tags: ["React", "Tailwind", "Data Viz", "Figma"],
      },
      {
        title: "Machine Learning Canvas Workflow Builder",
        description: "Interactive canvas-based ML pipeline visualizer with live node validations, zoom controls, and DAG execution tracking.",
        projectUrl: "https://ml-builder.justfai.io",
        tags: ["React", "TypeScript", "Canvas", "UI/UX"],
      }
    ],
    experiences: [
      {
        company: "Apex Design Labs",
        role: "Lead Product Designer",
        startDate: new Date("2021-03-01"),
        current: true,
        description: "Leading design and design system implementation for enterprise AI analytics software."
      }
    ],
    verification: {
      identityVerified: true,
      emailVerified: true,
      phoneVerified: true,
      bankVerified: true,
    }
  },
  {
    email: "marcus.thorne@justfai.io",
    password: "Password123!",
    fullName: "Marcus Thorne",
    headline: "Principal Frontend Engineer & Data Architecture Lead",
    bio: "Exceptional technical overlap in React, TypeScript, GraphQL, and D3.js. Specializing in high data-density dashboards with microsecond render optimizations.",
    country: "United Kingdom",
    state: "Greater London",
    city: "London",
    experienceYears: 10,
    hourlyRate: 145,
    availability: "AVAILABLE",
    employmentType: "CONTRACT",
    aiMatchScore: 92,
    profilePhoto: "https://lh3.googleusercontent.com/aida-public/AB6AXuAQfko0BVoVDENm2rp1kDVdzAX8IB0xZDoK39IH0T3iQzG3S6xMgxcNaRzTBiKHNzTj7HMz8wBKIAo4r-igAdMsYoYVXiuMQUpcg-mHE3b6TNCrYGc6b4FH5QaPEMdFffBiRirZx66YSObczoj8LEYkOO2ioPqQuCCw86lAzOPW2SBZJItjhgaoI0RzxOt7-sEXprCbjE-fdcNKe2KFEF4mIsgjJ0jM0O02BR6y1H_tehoSx5I52Z0k",
    skills: [
      { name: "TypeScript", years: 7, level: "EXPERT", verified: true },
      { name: "React", years: 8, level: "EXPERT", verified: true },
      { name: "GraphQL", years: 5, level: "ADVANCED", verified: true },
      { name: "D3.js", years: 6, level: "EXPERT", verified: true },
      { name: "Next.js", years: 5, level: "EXPERT", verified: true },
    ],
    portfolio: [
      {
        title: "Real-time Telemetry & Metrics Console",
        description: "Websocket-powered telemetry viewer handling 50k events per second with sub-16ms render frames.",
        projectUrl: "https://telemetry.justfai.io",
        tags: ["React", "TypeScript", "D3.js", "WebSockets"],
      }
    ],
    verification: {
      identityVerified: true,
      emailVerified: true,
      phoneVerified: true,
      bankVerified: true,
    }
  },
  {
    email: "sarah.johnson@justfai.io",
    password: "Password123!",
    fullName: "Sarah Johnson",
    headline: "Senior UI/UX & Design Systems Lead",
    bio: "Designed 10+ fintech and enterprise SaaS platforms with high user retention and fast delivery. Pioneer of tokenized dark-mode design systems.",
    country: "United States",
    state: "Washington",
    city: "Seattle",
    experienceYears: 7,
    hourlyRate: 125,
    availability: "AVAILABLE",
    employmentType: "FREELANCER",
    aiMatchScore: 88,
    profilePhoto: "https://lh3.googleusercontent.com/aida-public/AB6AXuAru7K7sp24QUrupFTrokmHMwgeZ9J1NDH6NENUC8r3mu6jN40mpXDQxqu4eYoWMJ0uK0I2lu7vZrt-7GtErbmei9JJhp-yN3WRsX7ZRj8ASh581WIA8iIQ7B3dHxvCAVXWn39BpDgFyr6N_C0h0jgPYq-9U6cWsavo5yXcVGUWPsnlHznywFt660z-c0rMY87ANCTMrGmE220Hsfh36EfN6KcBpR6lh7uFZKKuBewj_1ZMcuL0lSYd",
    skills: [
      { name: "Figma", years: 7, level: "EXPERT", verified: true },
      { name: "Design Systems", years: 6, level: "EXPERT", verified: true },
      { name: "React", years: 4, level: "INTERMEDIATE", verified: true },
      { name: "Accessibility", years: 5, level: "ADVANCED", verified: true },
    ],
    portfolio: [
      {
        title: "Enterprise Multi-Tenant Design System",
        description: "End-to-end design tokens, component library, and Figma variables for a Fortune 500 SaaS suite.",
        tags: ["Figma", "Design Systems", "Accessibility"],
      }
    ],
    verification: {
      identityVerified: true,
      emailVerified: true,
      phoneVerified: true,
      bankVerified: true,
    }
  },
  {
    email: "alex.vance@justfai.io",
    password: "Password123!",
    fullName: "Alex Vance",
    headline: "Full-Stack Analytics Engineer",
    bio: "Strong end-to-end full stack proficiency with high data-density dashboard development experience using Next.js, Python FastAPI, and PostgreSQL.",
    country: "Canada",
    state: "Ontario",
    city: "Toronto",
    experienceYears: 6,
    hourlyRate: 130,
    availability: "AVAILABLE",
    employmentType: "FREELANCER",
    aiMatchScore: 85,
    profilePhoto: "https://lh3.googleusercontent.com/aida-public/AB6AXuAjdqW8a3dD_Iqo6POOaJpBqfQkKPkBSQ9TIz14HFohOQfUCCRBowJo0K1m2qZuw9D8v8kHp2uMtV_ijw06JSgEeXPAxS5BSfe9WrIfFcSb847srVWOjWHsPQKc1-Tg0qFwZCM37QQmfVIVbrLuhr71vpdMDf-Y7v3HhFIv0eJSt9NupNJgvntdAvhrks1TwPt3aB9vFp7nzO070b-7Copd8Rpzn88E-PvQKqz5ysquNE_VL5bLS7CQ",
    skills: [
      { name: "Next.js", years: 5, level: "EXPERT", verified: true },
      { name: "Python", years: 6, level: "EXPERT", verified: true },
      { name: "Tailwind CSS", years: 4, level: "ADVANCED", verified: true },
      { name: "PostgreSQL", years: 6, level: "EXPERT", verified: true },
    ],
    portfolio: [
      {
        title: "Predictive Sales & Revenue Forecast Engine",
        description: "AI-assisted forecasting web application visualizing Monte Carlo simulations and cohort churn rates.",
        tags: ["Next.js", "Python", "PostgreSQL", "Tailwind"],
      }
    ],
    verification: {
      identityVerified: true,
      emailVerified: true,
      phoneVerified: true,
      bankVerified: true,
    }
  }
];

async function seed() {
  try {
    await connectDB();
    const User = UserModel.Schema || UserModel;
    const Freelancer = FreelancerModel.Schema || FreelancerModel;

    console.log("Seeding freelancers...");
    for (const item of sampleFreelancers) {
      let user = await User.findOne({ email: item.email });
      if (!user) {
        const hashedPassword = await bcrypt.hash(item.password, 10);
        user = await User.create({
          email: item.email,
          passwordHash: hashedPassword,
          role: "FREELANCER",
          status: "ACTIVE",
          emailVerified: true,
          phoneVerified: true,
        });
        console.log(`Created user: ${user.email} (${user._id})`);
      }

      let profile = await Freelancer.findOne({ userId: user._id });
      if (!profile) {
        profile = await Freelancer.create({
          userId: user._id,
          displayName: item.fullName,
          headline: item.headline,
          bio: item.bio,
          country: item.country,
          state: item.state,
          city: item.city,
          experienceYears: item.experienceYears,
          hourlyRate: item.hourlyRate,
          availability: item.availability,
          employmentType: item.employmentType,
          profilePhoto: item.profilePhoto,
          profileCompletion: 100,
          profileStrength: 95,
          aiMatchScore: item.aiMatchScore,
          trustScore: 98,
          skills: item.skills,
          portfolio: item.portfolio,
          experiences: item.experiences || [],
          verification: item.verification,
        });
        console.log(`Created freelancer profile: ${profile.displayName} (${profile._id})`);
      } else {
        console.log(`Freelancer profile already exists for: ${profile.displayName} (${profile._id})`);
      }
    }

    console.log("✅ Seeding completed successfully!");
    process.exit(0);
  } catch (err) {
    console.error("❌ Seeding error:", err);
    process.exit(1);
  }
}

seed();
