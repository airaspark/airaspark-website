import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, Check, Code2, Smartphone, Sparkles } from "lucide-react";
import Navbar from "../components/Navbar";
import Footer from "../components/Footer";

type Category = "Website Development" | "Mobile App Development" | "Custom Software";

const packages = {
  "Website Development": [
    {
      name: "Starter Pack",
      price: "₹6,999 onwards",
      features: ["Up to 5 pages", "Responsive design", "Basic SEO setup", "Contact form / WhatsApp integration"],
    },
    {
      name: "Business Pack",
      price: "₹12,999 onwards",
      features: ["Up to 10 pages", "Advanced UI/UX design", "SEO optimization", "Business integrations (Maps, Analytics, etc.)"],
      popular: true,
    },
    {
      name: "Premium Responsive Pack",
      price: "₹18,999 onwards",
      features: ["Up to 20 pages", "Custom design and animations", "Advanced SEO and performance", "Integrations (CRM, booking, payments, etc.)"],
    },
  ],
  "Mobile App Development": [
    {
      name: "Starter App",
      price: "₹29,999 onwards",
      features: ["Android app ", "Up to 5 core screens", "Modern, user-friendly UI", "Basic features (login, profile, etc.)", "Play Store / App Store deployment support"],
    },
    {
      name: "Business App",
      price: "₹59,999 onwards",
      features: ["Android app ( iOS excl)", "Up to 10–15 screens", "Advanced UI/UX design", "Backend and database integration", "Essential business features (booking, orders, payments, etc.)"],
      popular: true,
    },
    {
      name: "Enterprise App",
      price: "₹1,19,999 onwards",
      features: ["Android and iOS", "Custom screens and advanced workflows", "Third-party integrations (Razorpay, Maps, etc.)", "Admin panel (Web)", "Scalable, high-performance architecture"],
    },
  ],
};

const categories: Array<{ name: Category; icon: typeof Code2 }> = [
  { name: "Website Development", icon: Code2 },
  { name: "Mobile App Development", icon: Smartphone },
  { name: "Custom Software", icon: Sparkles },
];

export default function Pricing() {
  const [activeCategory, setActiveCategory] = useState<Category>("Website Development");
  const [status, setStatus] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const navigate = useNavigate();

  const openContact = (service: Category, packageName: string) => {
    navigate("/", { state: { pricingSelection: { service, packageName } } });
  };

  const handleIdeaSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) return;

    const form = event.currentTarget;
    const formData = new FormData(form);
    const fullName = String(formData.get("fullName") || "").trim();
    const email = String(formData.get("email") || "").trim();
    const phone = String(formData.get("phone") || "").trim();
    const problem = String(formData.get("problem") || "").trim();
    const idea = String(formData.get("idea") || "").trim();

    if (fullName.length < 2) {
      setStatus("Please enter a valid full name.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setStatus("Please enter a valid email address.");
      return;
    }
    if (phone.length < 6) {
      setStatus("Please enter a valid phone number.");
      return;
    }
    if (problem.length < 10 || idea.length < 10) {
      setStatus("Please describe the problem and software idea in at least 10 characters each.");
      return;
    }

    setIsSubmitting(true);
    setStatus("Transmitting...");

    try {
      const idempotencyKey = typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const response = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          name: fullName,
          email,
          source: "public-custom-software-form",
          idempotencyKey,
          message: `Custom Software enquiry submitted from the Pricing page.\nPhone: ${phone}\nCompany: ${String(formData.get("company") || "Not provided")}\nProblem: ${problem}\nIdea: ${idea}\nRequired features: ${String(formData.get("features") || "Not provided")}\nEstimated budget: ${String(formData.get("budget") || "Not provided")}\nExpected timeline: ${String(formData.get("timeline") || "Not provided")}`,
        }),
      });
      const data = await response.json().catch(() => null);

      if (!response.ok || !data?.success) {
        throw new Error(data?.message || "We could not submit your idea. Please try again.");
      }

      setStatus(data.message || "Your enquiry was submitted.");
      form.reset();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Failed to submit your idea. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const shareIdea = () => {
    setActiveCategory("Custom Software");
    setTimeout(() => document.getElementById("custom-software-form")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  };

  return (
    <div className="min-h-screen bg-[#0B1220] text-white overflow-x-hidden">
      <Navbar />
      <main className="relative pt-32 sm:pt-36 pb-24">
        <div className="absolute inset-0 cyber-grid opacity-20 pointer-events-none" />
        <div className="absolute top-20 left-1/2 -translate-x-1/2 w-[52rem] h-[32rem] radial-glow-heavy opacity-70 pointer-events-none" />

        <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <header className="text-center max-w-3xl mx-auto mb-10 sm:mb-14">
            <p className="text-[#4C8DFF] text-xs sm:text-sm font-mono uppercase tracking-[0.28em] mb-4">Transparent project starting points</p>
            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-display font-bold tracking-tight">Choose a solution that <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#4C8DFF] to-[#A855F7]">matches your ambition</span></h1>
            <p className="mt-5 text-[#AAB7C4] text-base sm:text-lg leading-relaxed">Explore flexible development packages built for modern businesses.</p>
          </header>

          <div className="flex flex-col sm:flex-row justify-center gap-3 mb-10 sm:mb-12" role="tablist" aria-label="Pricing categories">
            {categories.map(({ name, icon: Icon }) => {
              const active = activeCategory === name;
              return (
                <button
                  key={name}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveCategory(name)}
                  className={`flex items-center justify-center gap-2.5 rounded-xl px-5 py-3.5 text-sm sm:text-base font-semibold transition-all duration-300 border ${active ? "bg-[#4C8DFF]/15 border-[#4C8DFF] text-white shadow-[0_0_24px_rgba(76,141,255,0.16)]" : "bg-white/[0.03] border-white/10 text-[#AAB7C4] hover:text-white hover:border-[#4C8DFF]/40"}`}
                >
                  <Icon className={`w-5 h-5 ${active ? "text-[#4C8DFF]" : ""}`} />
                  {name}
                </button>
              );
            })}
          </div>

          {activeCategory !== "Custom Software" ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 lg:gap-6 items-stretch">
              {packages[activeCategory].map((item) => (
                <article key={item.name} className={`relative flex flex-col rounded-2xl p-6 sm:p-7 border glass-panel-hover ${item.popular ? "border-[#4C8DFF]/70 shadow-[0_0_36px_rgba(76,141,255,0.14)] md:-translate-y-2" : "border-white/10"}`}>
                  {item.popular && (
                    <div className="absolute -top-3 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-gradient-to-r from-[#4C8DFF] to-[#8B5CF6] px-4 py-1.5 text-xs font-bold tracking-wide text-white shadow-[0_0_20px_rgba(76,141,255,0.35)]">Most Popular</div>
                  )}
                  <h2 className="text-xl font-display font-bold mt-2">{item.name}</h2>
                  <p className="mt-4 text-2xl sm:text-[1.65rem] leading-tight font-display font-bold text-white">{item.price}</p>
                  <div className="h-px bg-gradient-to-r from-[#4C8DFF]/40 via-white/10 to-transparent my-6" />
                  <ul className="flex-1 space-y-3.5">
                    {item.features.map((feature) => (
                      <li key={feature} className="flex gap-3 text-sm text-[#C2CCDA] leading-relaxed">
                        <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#4C8DFF]/10 text-[#4C8DFF] border border-[#4C8DFF]/20"><Check className="w-3 h-3" /></span>
                        {feature}
                      </li>
                    ))}
                  </ul>
                  <button type="button" onClick={() => openContact(activeCategory, item.name)} className="mt-8 w-full flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#4C8DFF] to-[#2563EB] px-5 py-3.5 font-bold text-white shadow-[0_10px_30px_rgba(76,141,255,0.18)] hover:shadow-[0_12px_34px_rgba(76,141,255,0.32)] hover:-translate-y-0.5 transition-all">
                    Get Started <ArrowRight className="w-4 h-4" />
                  </button>
                </article>
              ))}
            </div>
          ) : (
            <section id="custom-software-form" className="scroll-mt-28 grid lg:grid-cols-[0.72fr_1.28fr] gap-6 lg:gap-8">
              <div className="glass-panel rounded-2xl p-6 sm:p-8 lg:p-10 border border-[#4C8DFF]/20">
                <div className="w-12 h-12 rounded-xl bg-[#4C8DFF]/10 border border-[#4C8DFF]/30 flex items-center justify-center mb-6"><Sparkles className="w-6 h-6 text-[#4C8DFF]" /></div>
                <p className="text-xs text-[#4C8DFF] font-mono uppercase tracking-[0.22em]">Custom solutions</p>
                <h2 className="mt-3 text-3xl sm:text-4xl font-display font-bold">Have a software idea or a difficult business problem?</h2>
                <p className="mt-5 text-[#AAB7C4] leading-relaxed">Tell us what you want to build. Our team will review your requirements and prepare the right approach for your goals.</p>
              </div>

              <form onSubmit={handleIdeaSubmit} className="glass-panel rounded-2xl p-6 sm:p-8 border border-white/10">
                <div className="grid sm:grid-cols-2 gap-5">
                  <label className="flex flex-col gap-2 text-sm text-[#C2CCDA]">Full name *<input name="fullName" required className="portal-input" placeholder="Your name" /></label>
                  <label className="flex flex-col gap-2 text-sm text-[#C2CCDA]">Company name<input name="company" className="portal-input" placeholder="Company (optional)" /></label>
                  <label className="flex flex-col gap-2 text-sm text-[#C2CCDA]">Email address *<input name="email" type="email" required className="portal-input" placeholder="you@company.com" /></label>
                  <label className="flex flex-col gap-2 text-sm text-[#C2CCDA]">Phone number *<input name="phone" type="tel" required className="portal-input" placeholder="Your phone number" /></label>
                  <label className="sm:col-span-2 flex flex-col gap-2 text-sm text-[#C2CCDA]">What problem do you want to solve? *<textarea name="problem" required rows={3} className="portal-input resize-none" placeholder="Describe the business problem" /></label>
                  <label className="sm:col-span-2 flex flex-col gap-2 text-sm text-[#C2CCDA]">Describe your software idea *<textarea name="idea" required rows={4} className="portal-input resize-none" placeholder="Tell us about the solution you have in mind" /></label>
                  <label className="sm:col-span-2 flex flex-col gap-2 text-sm text-[#C2CCDA]">Required features<textarea name="features" rows={3} className="portal-input resize-none" placeholder="Features (optional)" /></label>
                  <label className="flex flex-col gap-2 text-sm text-[#C2CCDA]">Estimated budget<input name="budget" className="portal-input" placeholder="Optional" /></label>
                  <label className="flex flex-col gap-2 text-sm text-[#C2CCDA]">Expected timeline<input name="timeline" className="portal-input" placeholder="Optional" /></label>
                </div>
                <button type="submit" disabled={isSubmitting} className="mt-6 w-full sm:w-auto flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#4C8DFF] to-[#2563EB] px-7 py-3.5 font-bold hover:-translate-y-0.5 transition-transform shadow-[0_12px_30px_rgba(76,141,255,0.2)] disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:translate-y-0">
                  {isSubmitting ? "Transmitting..." : "Submit Your Idea"} <ArrowRight className="w-4 h-4" />
                </button>
                {status && <p className="mt-4 rounded-lg border border-[#4C8DFF]/20 bg-[#4C8DFF]/10 px-4 py-3 text-sm text-[#4C8DFF]">{status}</p>}
              </form>
            </section>
          )}

          {activeCategory !== "Custom Software" && (
            <button type="button" onClick={shareIdea} className="mx-auto mt-9 flex items-center gap-2 text-sm font-semibold text-[#AAB7C4] hover:text-white transition-colors">
              Need a custom solution? <span className="text-[#4C8DFF] underline underline-offset-4">Share Your Idea</span>
            </button>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
}
