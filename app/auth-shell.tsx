import { BriefcaseBusiness, CalendarCheck2, ClipboardList, MessageSquare } from "lucide-react";
import type { ReactNode } from "react";

export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <main className="auth-shell">
      <aside className="auth-story" aria-label="About Shortlist">
        <div className="brand"><span className="brand-mark"><ClipboardList size={22} strokeWidth={2.2} /></span><span>Shortlist</span></div>
        <div className="auth-story-content">
          <h2>From shortlist to interview.</h2>
          <p>One workspace for offshore recruiters and their hiring clients.</p>
          <div className="auth-flow" aria-hidden="true">
            <div><span className="stat-icon peach"><BriefcaseBusiness size={20} /></span><strong>Shortlist submitted</strong></div>
            <div><span className="stat-icon lavender"><MessageSquare size={20} /></span><strong>Client feedback received</strong></div>
            <div><span className="stat-icon mint"><CalendarCheck2 size={20} /></span><strong>Interview arranged</strong></div>
          </div>
        </div>
      </aside>
      <div className="auth-main">
        <div className="auth-content">
          <div className="auth-mobile-brand"><span className="brand-mark"><ClipboardList size={21} /></span>Shortlist</div>
          {children}
        </div>
      </div>
    </main>
  );
}
