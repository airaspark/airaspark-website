import { motion } from "motion/react";
import {
  ArrowUpRight,
  BrainCircuit,
  CarFront,
  Compass,
  MapPin,
  RadioTower,
  Route,
  ShieldCheck,
  Sparkles,
} from "lucide-react";

const projects = [
  {
    title: "ChatMaps",
    category: "Digital Platform / Application",
    description:
      "A location-based discovery platform connecting people with local street food vendors and nearby food destinations. Discover food, explore local vendors and connect with businesses through one convenient digital experience.",
    features: [
      "Nearby discovery",
      "Vendor visibility",
      "Local food connections",
      "Location-based experience",
    ],
    tags: ["Digital platform", "Location-based discovery", "Local commerce"],
    status: "Public Website",
    icon: Compass,
    accent: "blue",
    href: "https://www.chatmaps.in",
    action: "Visit Website",
  },
  {
    title: "Driver Drowsiness Detection",
    category: "IoT / Automotive Safety",
    description:
      "An engineering prototype designed to identify signs of driver drowsiness and provide immediate alerts that demonstrate ways to reduce fatigue-related driving risks.",
    features: [
      "Drowsiness detection",
      "Real-time alerts",
      "Buzzer warning",
      "Seat vibration",
      "ESP32 integration",
    ],
    tags: ["ESP32", "Embedded hardware", "Alert system"],
    status: "Engineering Project / Prototype",
    icon: CarFront,
    accent: "cyan",
  },
  {
    title: "Transportation & Mobility Applications",
    category: "Transportation Technology / Mobility",
    description:
      "A transportation technology initiative focused on simplifying operations, improving coordination and providing better visibility into transportation activities.",
    features: [
      "Digital transport management",
      "Vehicle & trip coordination",
      "Tracking & monitoring",
      "Operational dashboards",
    ],
    tags: ["Mobility applications", "Vehicle coordination", "Operations"],
    status: "In Development",
    icon: Route,
    accent: "violet",
  },
  {
    title: "AIRASPARK™ AI AGENTIC MESH",
    category: "Artificial Intelligence / Enterprise Automation",
    description:
      "An AI research initiative exploring how specialized agents can collaborate to handle complex tasks, coordinate workflows and support enterprise automation.",
    features: [
      "Multi-agent orchestration",
      "Task decomposition",
      "Workflow execution",
      "Agent collaboration",
    ],
    tags: ["Multi-agent systems", "Workflow orchestration", "AI research"],
    status: "Research / Development",
    icon: BrainCircuit,
    accent: "purple",
    featured: true,
  },
  {
    title: "SMART TRACKING & GEO-LOCATORS",
    category: "IoT / Geospatial Technology",
    description:
      "A prototype and research initiative connecting physical assets with digital monitoring systems to explore location intelligence, telemetry and real-time visibility.",
    features: [
      "GPS location tracking",
      "Geolocation monitoring",
      "Tracking dashboards",
      "Location history & telemetry",
    ],
    tags: ["GPS", "Geolocation", "Telemetry"],
    status: "Prototype / Research",
    icon: RadioTower,
    accent: "blue",
    featured: true,
  },
] as const;

const accentStyles = {
  blue: {
    icon: "bg-[#4C8DFF]/10 text-[#78A9FF] border-[#4C8DFF]/25",
    dot: "bg-[#4C8DFF]",
    border: "hover:border-[#4C8DFF]/35",
    glow: "from-[#4C8DFF]/10",
  },
  cyan: {
    icon: "bg-cyan-400/10 text-cyan-300 border-cyan-400/25",
    dot: "bg-cyan-300",
    border: "hover:border-cyan-300/35",
    glow: "from-cyan-400/10",
  },
  violet: {
    icon: "bg-violet-400/10 text-violet-300 border-violet-400/25",
    dot: "bg-violet-300",
    border: "hover:border-violet-300/35",
    glow: "from-violet-400/10",
  },
  purple: {
    icon: "bg-purple-400/10 text-purple-300 border-purple-400/25",
    dot: "bg-purple-300",
    border: "hover:border-purple-300/40",
    glow: "from-purple-400/15",
  },
} as const;

export default function FutureVision() {
  return (
    <section
      id="vision"
      className="relative overflow-hidden bg-[#07111F] py-20 sm:py-28"
    >
      <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#4C8DFF]/25 to-transparent" />
      <div className="absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-purple-400/20 to-transparent" />
      <div className="pointer-events-none absolute inset-0 cyber-grid opacity-10" />
      <div className="pointer-events-none absolute -left-40 top-1/4 h-96 w-96 rounded-full bg-[#4C8DFF]/10 blur-[120px]" />
      <div className="pointer-events-none absolute -right-40 bottom-0 h-96 w-96 rounded-full bg-purple-500/10 blur-[120px]" />

      <div className="relative z-10 mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <header className="mx-auto mb-12 max-w-3xl text-center sm:mb-16">
          <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-[#4C8DFF]/20 bg-[#4C8DFF]/5 px-3 py-1 text-xs font-mono uppercase tracking-[0.18em] text-[#78A9FF]">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> Selected
            Projects
          </div>
          <h2 className="font-display text-3xl font-bold uppercase tracking-tight text-white sm:text-5xl">
            Vision in Progress
          </h2>
          <p className="mx-auto mt-4 max-w-2xl text-sm leading-relaxed text-[#AAB7C4] sm:text-base">
            A selection of platforms, engineering prototypes and research
            initiatives across digital experiences, mobility, AI and connected
            technology.
          </p>
        </header>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-6 xl:gap-6">
          {projects.map((project, index) => {
            const Icon = project.icon;
            const accent = accentStyles[project.accent];
            const featured = "featured" in project && project.featured;

            return (
              <motion.article
                key={project.title}
                initial={{ opacity: 0, y: 22 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: "-40px" }}
                transition={{
                  duration: 0.45,
                  delay: index * 0.06,
                  ease: "easeOut",
                }}
                className={`group relative flex min-w-0 flex-col overflow-hidden rounded-2xl border bg-[#101B2D]/75 p-5 shadow-[0_16px_45px_rgba(2,6,23,0.2)] transition-all duration-300 sm:p-7 ${accent.border} ${
                  featured ? "border-white/10 xl:col-span-3" : "border-white/[0.07] xl:col-span-2"
                }`}
              >
                {featured && (
                  <div
                    className={`pointer-events-none absolute inset-x-0 top-0 h-40 bg-gradient-to-b ${accent.glow} to-transparent opacity-70`}
                  />
                )}

                <div className="relative flex items-start justify-between gap-4">
                  <div
                    className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border ${accent.icon}`}
                  >
                    <Icon
                      className="h-6 w-6"
                      strokeWidth={1.8}
                      aria-hidden="true"
                    />
                  </div>
                  <span className="inline-flex max-w-[65%] items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-right text-[10px] font-medium leading-snug text-[#C2CCDA] sm:text-xs">
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${accent.dot}`}
                    />
                    {project.status}
                  </span>
                </div>

                <div className="relative mt-5 flex-1">
                  <p className="mb-2 text-[10px] font-mono uppercase leading-relaxed tracking-[0.12em] text-[#8FA2B9] sm:text-xs">
                    {project.category}
                  </p>
                  <h3
                    className={`break-words font-display font-bold leading-tight text-white ${
                      featured ? "text-xl sm:text-2xl" : "text-lg sm:text-xl"
                    }`}
                  >
                    {project.title}
                  </h3>
                  <p className="mt-3 text-sm leading-relaxed text-[#AAB7C4]">
                    {project.description}
                  </p>

                  <div className="mt-5">
                    <p className="mb-2 text-[10px] font-mono uppercase tracking-[0.14em] text-[#71839A]">
                      Key capabilities
                    </p>
                    <ul className="flex flex-wrap gap-2">
                      {project.features.map((feature) => (
                        <li
                          key={feature}
                          className="rounded-lg border border-white/[0.07] bg-[#07111F]/70 px-2.5 py-1.5 text-[11px] leading-snug text-[#B9C6D6]"
                        >
                          {feature}
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="mt-5 flex flex-wrap gap-2">
                    {project.tags.map((tag) => (
                      <span
                        key={tag}
                        className="rounded-md bg-white/[0.035] px-2 py-1 font-mono text-[10px] text-[#8497AE]"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="relative mt-6 border-t border-white/[0.07] pt-4">
                  {"href" in project ? (
                    <a
                      href={project.href}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="inline-flex items-center gap-2 text-sm font-semibold text-[#8CB4FF] transition-colors hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#4C8DFF]"
                    >
                      {project.action}
                      <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                    </a>
                  ) : (
                    <div className="inline-flex items-center gap-2 text-xs font-medium text-[#899BB0]">
                      {index === 1 ? (
                        <ShieldCheck className="h-4 w-4 text-cyan-300" aria-hidden="true" />
                      ) : (
                        <MapPin className="h-4 w-4 text-[#8CB4FF]" aria-hidden="true" />
                      )}
                      Project details shown above
                    </div>
                  )}
                </div>
              </motion.article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
