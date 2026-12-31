/**
 * @file Help.jsx
 * @description FAQ and Help Page styled with Tailwind CSS v4.
 */

import React, { useState } from 'react';
import { ChevronDown, HelpCircle } from 'lucide-react';
import FeedbackForm from '../components/FeedbackForm';

const FAQS = [
  {
    question: 'How do I start a new chat?',
    answer: 'On the home page, enter a unique name for your chat room, provide an access key, and click "Join Chat Room". Share the URL (e.g. /chat/room-name) and the key with others to invite them into the conversation.'
  },
  {
    question: 'How do I create a project?',
    answer: 'On the home page, use the "Project room" section to enter a project name and an access key, then click "Create & open". A shared workspace with a whiteboard, rich text document, and code editor will be generated instantly.'
  },
  {
    question: 'Is my data private?',
    answer: 'Yes. We do not collect or request personal information. Each collaborator is assigned a temporary, anonymous name. Project and chat data are stored for persistence so you can resume work, but are never linked to your real identity.'
  },
  {
    question: 'Can I share a project link?',
    answer: "Absolutely. Share the project URL and the access key with anyone you'd like to collaborate with. They can join instantly and see real-time updates as you draw, write, and edit code together."
  }
];

export default function Help() {
  const [activeIndex, setActiveIndex] = useState(null);

  const toggleAccordion = (index) => {
    setActiveIndex((prev) => (prev === index ? null : index));
  };

  return (
    <main className="mx-auto w-full max-w-[820px] flex-1 px-5 py-10">
      <div className="mb-8 flex items-center justify-center gap-3">
        <HelpCircle size={32} className="text-primary" />
        <h2 className="m-0 text-3xl font-bold tracking-tight text-foreground">Help &amp; FAQs</h2>
      </div>

      <div className="flex flex-col gap-3">
        {FAQS.map((faq, index) => {
          const isActive = activeIndex === index;
          return (
            <div
              key={index}
              className="overflow-hidden rounded-2xl border border-border bg-surface shadow-sm transition"
            >
              <button
                type="button"
                aria-expanded={isActive}
                onClick={() => toggleAccordion(index)}
                className="flex w-full cursor-pointer items-center justify-between gap-4 border-none bg-transparent px-5 py-4 text-left text-[0.98rem] font-semibold text-foreground transition hover:bg-canvas/60"
              >
                <span>{faq.question}</span>
                <ChevronDown
                  size={18}
                  className={`shrink-0 text-muted transition-transform duration-200 ${isActive ? 'rotate-180 text-primary' : ''}`}
                />
              </button>

              {isActive && (
                <div className="border-t border-border px-5 py-4">
                  <p className="m-0 text-sm leading-relaxed text-muted">{faq.answer}</p>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-10 rounded-2xl border border-border bg-surface p-6 shadow-sm">
        <h3 className="mb-1 text-lg font-semibold text-foreground">Send Feedback</h3>
        <p className="mt-0 mb-4 text-sm text-muted">Share suggestions, report bugs, or give general feedback.</p>
        <FeedbackForm onSuccess={() => {}} />
      </div>
    </main>
  );
}
