import { MATCH_DEMO_ID } from "@krikbuzz/shared";
import { prisma } from "./lib/prisma.js";
import { env } from "./config/env.js";
import bcrypt from "bcryptjs";

const TEAM_A = "Falcons";
const TEAM_B = "Hawks";

const BATTER_NAMES_A = [
  "Arjun Mehta", "Rohan Iyer", "Kabir Singh", "Dev Malhotra", "Vihaan Rao",
  "Aditya Kulkarni", "Yash Thakur", "Neil D'Souza", "Farhan Qureshi", "Karan Bedi", "Zoya Ansari",
];
const BATTER_NAMES_B = [
  "Imran Sheikh", "Dev Patil", "Aarav Choudhury", "Riaz Khan", "Sameer Nair",
  "Tejas Menon", "Omar Farooq", "Nikhil Bose", "Harsh Vardhan", "Iqbal Khan", "Mira Joshi",
];
const BOWLERS_A = ["Dev Malhotra", "Vihaan Rao", "Aditya Kulkarni", "Yash Thakur", "Farhan Qureshi"];
const BOWLERS_B = ["Imran Sheikh", "Dev Patil", "Aarav Choudhury", "Riaz Khan", "Sameer Nair"];

/** Idempotent seed: demo match + players + admin user. */
export async function seed() {
  // Admin user (env-configured, never from public input).
  const adminEmail = env.adminEmail.toLowerCase();
  const existingAdmin = await prisma.user.findUnique({ where: { email: adminEmail } });
  if (!existingAdmin) {
    await prisma.user.create({
      data: {
        email: adminEmail,
        name: "Match Admin",
        passwordHash: await bcrypt.hash(env.adminPassword, 12),
        role: "ADMIN",
      },
    });
    console.log(`Seeded admin user: ${adminEmail}`);
  }

  const existing = await prisma.match.findUnique({ where: { id: MATCH_DEMO_ID } });
  if (existing) {
    console.log(`Demo match '${MATCH_DEMO_ID}' already exists — skipping match seed.`);
    return;
  }

  await prisma.match.create({
    data: {
      id: MATCH_DEMO_ID,
      title: "Krikbuzz Demo T20",
      series: "Krikbuzz Live Demo Series",
      teamA: TEAM_A,
      teamB: TEAM_B,
      status: "LIVE",
      currentInnings: 1,
      oversPerInnings: env.demoOversPerInnings,
      players: {
        create: [
          ...BATTER_NAMES_A.map((name) => ({
            team: TEAM_A,
            name,
            isBatter: true,
            isBowler: BOWLERS_A.includes(name),
          })),
          ...BATTER_NAMES_B.map((name) => ({
            team: TEAM_B,
            name,
            isBatter: true,
            isBowler: BOWLERS_B.includes(name),
          })),
        ],
      },
    },
  });
  console.log(`Seeded demo match '${MATCH_DEMO_ID}' (${TEAM_A} vs ${TEAM_B}).`);
}

const invokedAsScript =
  process.argv[1] && import.meta.url === new URL(`file:///${process.argv[1].replace(/\\/g, "/")}`).href;

if (invokedAsScript) {
  seed()
    .then(() => process.exit(0))
    .catch((e) => {
      console.error(e);
      process.exit(1);
    });
}
