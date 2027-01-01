import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';

export default function Contact() {
  const [formData, setFormData] = useState({ name: '', email: '', message: '' });
  const [status, setStatus] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const location = useLocation();
  const pricingSelection = (location.state as { pricingSelection?: { service: string; packageName: string; country?: string; countryCode?: string; currency?: string; budget?: string } } | null)?.pricingSelection;

  useEffect(() => {
    const selection = pricingSelection;
    if (!selection) return;

    setFormData((current) => ({
      ...current,
      message: `I am interested in ${selection.service} — ${selection.packageName}. Please share more details and a quotation.`,
    }));

    setTimeout(() => {
      document.getElementById('contact')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 300);
  }, [location.state]);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isSubmitting) return;

    const name = formData.name.trim();
    const email = formData.email.trim();
    const message = formData.message.trim();

    if (name.length < 2) {
      setStatus('Please enter a valid name.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setStatus('Please enter a valid email address.');
      return;
    }
    if (message.length < 10) {
      setStatus('Please enter an enquiry of at least 10 characters.');
      return;
    }

    setIsSubmitting(true);
    setStatus('Transmitting...');

    try {
      const idempotencyKey = typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

      const response = await fetch('/api/contact', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          name,
          email,
          message,
          source: 'public-connect-portal',
          ...(pricingSelection ? pricingSelection : {}),
          idempotencyKey,
        }),
      });

      const data = await response.json().catch(() => null);

      if (!response.ok || !data?.success) {
        throw new Error(data?.message || 'The enquiry could not be sent. Please try again.');
      }

      setStatus(data.message || 'Your enquiry was submitted.');
      setFormData({ name: '', email: '', message: '' });
    } catch (error) {
      console.error('Connect Portal submission failed:', error);
      setStatus(error instanceof Error ? error.message : 'Failed to send message. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section id="contact" className="py-20 relative z-10 px-6 max-w-4xl mx-auto">
      <div className="glass-panel p-10 rounded-2xl border border-white/10">
        <h2 className="text-3xl font-display font-bold mb-6 text-white">Initialize Connect Portal</h2>
        
        <form onSubmit={handleSubmit} className="flex flex-col gap-6">
          <input 
            type="text" 
            value={formData.name} 
            onChange={(e) => setFormData({...formData, name: e.target.value})} 
            placeholder="Identity / Name" 
            className="bg-[#09111D]/50 border border-white/10 rounded-lg px-4 py-3 text-white focus:outline-none focus:border-[#4C8DFF] transition-colors"
            required
            minLength={2}
            maxLength={100}
          />
          <input 
            type="email" 
            value={formData.email} 
            onChange={(e) => setFormData({...formData, email: e.target.value})} 
            placeholder="Secure Transmission Email" 
            className="bg-[#09111D]/50 border border-white/10 rounded-lg px-4 py-3 text-white focus:outline-none focus:border-[#4C8DFF] transition-colors"
            required
            maxLength={254}
          />
          <textarea 
            value={formData.message} 
            onChange={(e) => setFormData({...formData, message: e.target.value})} 
            placeholder="Transmission Content" 
            rows={4}
            className="bg-[#09111D]/50 border border-white/10 rounded-lg px-4 py-3 text-white focus:outline-none focus:border-[#4C8DFF] transition-colors resize-none"
            required
            minLength={10}
            maxLength={5000}
          />
          
          <button 
            type="submit"
            disabled={isSubmitting}
            className="bg-white text-[#0B1220] hover:bg-[#4C8DFF] hover:text-white font-bold py-4 rounded-lg transition-all duration-300 font-display tracking-wide uppercase disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-white disabled:hover:text-[#0B1220]"
          >
            {isSubmitting ? 'Transmitting...' : 'Transmit Signal'}
          </button>
          
          {status && (
            <p className="text-center mt-2 text-[#4C8DFF] font-mono text-sm tracking-wide bg-[#4C8DFF]/10 py-2 rounded">
              {status}
            </p>
          )}
        </form>
      </div>
    </section>
  );
}