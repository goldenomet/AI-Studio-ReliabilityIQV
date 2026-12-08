import React, { useState } from 'react';
import { Linkedin, Twitter, Github, Youtube, Instagram, Lock, ArrowUpRight, Globe, ShieldCheck, X } from 'lucide-react';
import { openCookieSettings } from '../CookieConsent';

const logo = '/assets/aistudio/Glossy_Teal_Growth_Arrow_Emblem_587c276c.png';

export const SocialLink = ({ href, icon: Icon, label }: { href: string, icon: any, label: string }) => (
  <a 
    href={href} 
    target="_blank" 
    rel="noopener noreferrer" 
    className="w-10 h-10 rounded-full frosted-panel hover:bg-accent hover:text-white flex items-center justify-center text-text-primary hover:scale-105 transition-all duration-200"
    aria-label={label}
    title={label}
  >
    <Icon size={17} />
  </a>
);

export const Footer = ({ onNavigate }: { onNavigate?: (p: string) => void }) => {
  const [legalModal, setLegalModal] = useState<'privacy' | 'security' | 'terms' | null>(null);

  return (
    <>
      <footer className="bg-white/45 dark:bg-[#07142b]/58 backdrop-blur-3xl backdrop-saturate-180 text-text-primary pt-20 pb-12 transition-colors duration-500 border-t border-white/80 dark:border-blue-200/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)] dark:shadow-[inset_0_1px_0_rgba(224,242,254,0.16)] relative overflow-hidden">
        <div className="absolute -top-24 left-1/4 w-[420px] h-[220px] rounded-full bg-sky-200/35 dark:bg-sky-400/10 blur-[100px] pointer-events-none" />
        <div className="max-w-7xl mx-auto px-6 relative z-10">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-12 mb-16">
            
            {/* Brand column */}
            <div className="col-span-1">
              <div 
                className="flex items-center gap-3 mb-5 cursor-pointer group w-fit"
                onClick={() => onNavigate?.('home')}
              >
                <div className="w-10 h-10 rounded-full frosted-panel liquid-hover-sheen flex items-center justify-center p-1.5 group-hover:scale-105 transition-transform">
                  <img src={logo} alt="ReliabilityIQ" className="w-full h-full object-contain" />
                </div>
                <span className="text-xl font-extrabold tracking-tight text-text-primary font-sans">
                  Reliability<span className="text-accent">IQ</span>
                </span>
              </div>
              <p className="text-text-secondary font-sans text-sm leading-relaxed mb-7 max-w-xs">
                Optimizing mission-critical digital infrastructure from Lagos to the world. We build resilient systems for modern enterprises.
              </p>
              <div className="flex gap-2.5 items-center">
                <SocialLink href="https://youtube.com/shorts/6W0wKw3zz6w?si=Qfu9R35C7ozK7vQh" icon={Youtube} label="YouTube" />
                <SocialLink href="https://www.instagram.com/reliabilityiqventures?igsi=MWM3NngzdmF2dmtwbA==" icon={Instagram} label="Instagram" />
                <SocialLink href="https://www.linkedin.com" icon={Linkedin} label="LinkedIn" />
                <SocialLink href="https://x.com" icon={Twitter} label="Twitter" />
                <SocialLink href="https://github.com" icon={Github} label="Github" />
              </div>
            </div>

            {/* Services Links */}
            <div>
              <h4 className="font-sans text-xs uppercase tracking-widest text-accent font-bold mb-5">Services</h4>
              <ul className="flex flex-col gap-3 font-sans text-sm text-text-secondary">
                <li><button onClick={() => onNavigate?.('service-development')} className="hover:text-accent transition-colors text-left flex items-center gap-1.5 group cursor-pointer"><span>Web Operations</span> <ArrowUpRight size={13} className="opacity-0 group-hover:opacity-100 transition-opacity" /></button></li>
                <li><button onClick={() => onNavigate?.('service-automation')} className="hover:text-accent transition-colors text-left flex items-center gap-1.5 group cursor-pointer"><span>AI Automations</span> <ArrowUpRight size={13} className="opacity-0 group-hover:opacity-100 transition-opacity" /></button></li>
                <li><button onClick={() => onNavigate?.('service-gis')} className="hover:text-accent transition-colors text-left flex items-center gap-1.5 group cursor-pointer"><span>GIS Mapping</span> <ArrowUpRight size={13} className="opacity-0 group-hover:opacity-100 transition-opacity" /></button></li>
                <li><button onClick={() => onNavigate?.('service-documentation')} className="hover:text-accent transition-colors text-left flex items-center gap-1.5 group cursor-pointer"><span>Technical Reports</span> <ArrowUpRight size={13} className="opacity-0 group-hover:opacity-100 transition-opacity" /></button></li>
                <li><button onClick={() => onNavigate?.('service-branding')} className="hover:text-accent transition-colors text-left flex items-center gap-1.5 group cursor-pointer"><span>Content &amp; Design</span> <ArrowUpRight size={13} className="opacity-0 group-hover:opacity-100 transition-opacity" /></button></li>
              </ul>
            </div>

            {/* Company Links */}
            <div>
              <h4 className="font-sans text-xs uppercase tracking-widest text-accent font-bold mb-5">Company</h4>
              <ul className="flex flex-col gap-3 font-sans text-sm text-text-secondary">
                <li><button onClick={() => onNavigate?.('about')} className="hover:text-accent transition-colors text-left cursor-pointer">About Us</button></li>
                <li><button onClick={() => onNavigate?.('home')} className="hover:text-accent transition-colors text-left cursor-pointer">Case Studies</button></li>
                <li><button onClick={() => onNavigate?.('trending')} className="hover:text-accent transition-colors text-left cursor-pointer">Trending Solutions</button></li>
                <li><button onClick={() => onNavigate?.('contact')} className="hover:text-accent transition-colors text-left cursor-pointer">Contact &amp; Consult</button></li>
              </ul>
            </div>

            {/* Regional Presence */}
            <div>
              <h4 className="font-sans text-xs uppercase tracking-widest text-accent font-bold mb-5">Headquarters</h4>
              <div className="frosted-panel-elevated liquid-hover-sheen rounded-2xl p-5 font-sans text-xs space-y-3 relative overflow-hidden">
                <div className="absolute inset-0 glass-reflection" />
                <div className="relative z-10 flex items-start gap-2.5 pb-3 border-b border-border-subtle">
                  <Globe size={16} className="text-accent shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold text-text-primary">Lagos, Nigeria</p>
                    <p className="text-text-secondary mt-0.5">Ipaja Operations Hub · West Africa</p>
                  </div>
                </div>
                <div className="relative z-10">
                  <p className="font-semibold text-text-primary">Direct Inquiries</p>
                  <a href="mailto:info@reliabilityiqventures.com" className="text-accent hover:underline break-all mt-0.5 inline-block">
                    info@reliabilityiqventures.com
                  </a>
                </div>
              </div>
            </div>
          </div>

          <div className="pt-8 border-t border-border-subtle flex flex-col md:flex-row justify-between items-center gap-4 text-text-secondary font-sans text-xs">
            <p className="flex items-center gap-2">
              © {new Date().getFullYear()} ReliabilityIQ Ventures. All rights reserved.
              <button 
                onClick={() => onNavigate?.('admin')} 
                className="hover:text-accent transition-colors ml-2 opacity-40 hover:opacity-100 cursor-pointer"
                title="Admin Dashboard"
                aria-label="Admin Dashboard"
              >
                <Lock size={12} />
              </button>
            </p>
            <div className="flex flex-wrap justify-center gap-6 text-text-secondary">
              <button type="button" onClick={openCookieSettings} className="hover:text-accent transition-colors cursor-pointer">Cookie Settings</button>
              <button type="button" onClick={() => setLegalModal('privacy')} className="hover:text-text-primary transition-colors cursor-pointer">Privacy Policy</button>
              <button type="button" onClick={() => setLegalModal('terms')} className="hover:text-text-primary transition-colors cursor-pointer">Terms of Service</button>
              <button type="button" onClick={() => setLegalModal('security')} className="hover:text-text-primary transition-colors cursor-pointer">Security Standards</button>
            </div>
          </div>
        </div>
      </footer>

      {legalModal && (
        <div
          className="fixed inset-0 z-[140] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div
            onClick={() => setLegalModal(null)}
            className="absolute inset-0 bg-[#07142b]/45 backdrop-blur-sm"
          />
          <div className="relative w-full max-w-lg frosted-panel-elevated rounded-[28px] p-6 sm:p-7 overflow-hidden">
            <div aria-hidden="true" className="absolute inset-0 glass-reflection" />
            <div className="relative z-10 space-y-4">
              <div className="flex items-center justify-between gap-3 pb-3 border-b border-border-subtle">
                <div className="flex items-center gap-2.5">
                  <ShieldCheck size={20} className="text-accent" />
                  <h3 className="text-lg font-extrabold text-text-primary">
                    {legalModal === 'privacy' && 'Privacy & Cookie Policy'}
                    {legalModal === 'terms' && 'Terms of Service'}
                    {legalModal === 'security' && 'Platform Security Standards'}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setLegalModal(null)}
                  aria-label="Close modal"
                  className="w-9 h-9 rounded-full frosted-panel flex items-center justify-center text-text-primary hover:text-accent cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>
              {legalModal === 'privacy' && (
                <div className="text-xs sm:text-sm text-text-secondary space-y-2.5 leading-relaxed">
                  <p>ReliabilityIQ Ventures collects only the contact details and project briefs you voluntarily submit during consultations.</p>
                  <p>Cookie consent and session identifiers are stored in encrypted, HttpOnly, partitioned first-party cookies signed on our server—never sold or shared with ad networks.</p>
                </div>
              )}
              {legalModal === 'terms' && (
                <div className="text-xs sm:text-sm text-text-secondary space-y-2.5 leading-relaxed">
                  <p>Advisory briefs, architecture roadmaps, and AI estimates provided through this platform are informational until formalized in a signed statement of work.</p>
                  <p>Abusive automated traffic, credential probing, or unauthorized scraping is restricted by server-side rate controls.</p>
                </div>
              )}
              {legalModal === 'security' && (
                <div className="text-xs sm:text-sm text-text-secondary space-y-2.5 leading-relaxed">
                  <p>All administrative sessions and cookie consent tokens are HMAC-SHA256 signed with timing-safe verification, HttpOnly, Secure, SameSite=None, and Partitioned flags.</p>
                  <p>API endpoints enforce origin verification, payload limits, MIME header sanitization, sliding-window rate limits, and scrypt credential hashing.</p>
                </div>
              )}
              <div className="pt-2 flex justify-end gap-2">
                {legalModal === 'privacy' && (
                  <button
                    type="button"
                    onClick={() => {
                      setLegalModal(null);
                      openCookieSettings();
                    }}
                    className="frosted-panel px-4 py-2 rounded-full text-xs font-semibold text-accent hover:bg-accent/10 cursor-pointer"
                  >
                    Manage Cookies
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setLegalModal(null)}
                  className="crystal-button !px-5 !py-2 !text-xs cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

