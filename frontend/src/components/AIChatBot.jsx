/**
 * @file AIChatBot.jsx
 * @description Floating AI Chatbot widget styled with Tailwind CSS v4.
 * Supports drag-and-drop repositioning via pointer events (mouse + touch).
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useLocation } from 'react-router-dom';
import { Bot, X, Send, Sparkles, RefreshCw } from 'lucide-react';
import { getApiUrl } from '../config';
import { useFeatureAccess } from '../context/FeatureAccessContext';

export default function AIChatBot() {
  const location = useLocation();
  const isWorkspaceView =
    location.pathname.startsWith('/global-chat') ||
    location.pathname.startsWith('/chat') ||
    location.pathname.startsWith('/projects') ||
    location.pathname.startsWith('/office') ||
    location.pathname.startsWith('/call') ||
    location.pathname.startsWith('/document') ||
    location.pathname.startsWith('/code') ||
    location.pathname.startsWith('/whiteboard');

  const { isFeatureVisible, can } = useFeatureAccess();

  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState([
    {
      role: 'model',
      text: "Hi! I'm your **Trinetra AI Copilot**. I can help you write code, debug layout issues, draft document templates, or brainstorm project ideas. How can I help you today?"
    }
  ]);
  const [inputValue, setInputValue] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isMockMode, setIsMockMode] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const getInitialPos = () => {
    try {
      const saved = localStorage.getItem('trinetra-ai-bot-pos') || localStorage.getItem('anonhub-ai-bot-pos');
      if (saved) {
        const { x, y } = JSON.parse(saved);
        return {
          x: Math.min(Math.max(x, 0), window.innerWidth - 64),
          y: Math.min(Math.max(y, 0), window.innerHeight - 64)
        };
      }
    } catch (e) {
      console.error('Failed to parse saved chatbot position:', e);
    }
    return null;
  };

  const [pos, setPos] = useState(getInitialPos);
  const dragRef = useRef({ active: false, startX: 0, startY: 0, originX: 0, originY: 0 });
  const hasDraggedRef = useRef(false);
  const containerRef = useRef(null);
  const chatEndRef = useRef(null);

  useEffect(() => {
    if (chatEndRef.current) {
      chatEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isLoading]);

  useEffect(() => {
    if (!pos) return;
    try {
      localStorage.setItem('trinetra-ai-bot-pos', JSON.stringify(pos));
    } catch (_) {}
  }, [pos]);

  useEffect(() => {
    const handleResize = () => {
      setPos((prev) => {
        if (!prev) return null;
        return {
          x: Math.min(Math.max(prev.x, 0), window.innerWidth - 64),
          y: Math.min(Math.max(prev.y, 0), window.innerHeight - 64)
        };
      });
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const onPointerDown = useCallback((e) => {
    if (e.target.closest('.ai-chatbot-window')) return;
    e.preventDefault();
    let currentX = pos ? pos.x : window.innerWidth - 80;
    let currentY = pos ? pos.y : window.innerHeight - 80;
    if (containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      currentX = rect.left;
      currentY = rect.top;
    }
    dragRef.current = { active: true, startX: e.clientX, startY: e.clientY, originX: currentX, originY: currentY };
    hasDraggedRef.current = false;
    setIsDragging(false);
    containerRef.current?.setPointerCapture(e.pointerId);
  }, [pos]);

  const onPointerMove = useCallback((e) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (!hasDraggedRef.current && Math.hypot(dx, dy) > 8) {
      hasDraggedRef.current = true;
      setIsDragging(true);
    }
    if (!hasDraggedRef.current) return;
    const BUBBLE_SIZE = 64;
    setPos({
      x: Math.min(Math.max(dragRef.current.originX + dx, 0), window.innerWidth - BUBBLE_SIZE),
      y: Math.min(Math.max(dragRef.current.originY + dy, 0), window.innerHeight - BUBBLE_SIZE)
    });
  }, []);

  const onPointerUp = useCallback(() => {
    if (!dragRef.current.active) return;
    dragRef.current.active = false;
    if (!hasDraggedRef.current) {
      setIsOpen((prev) => !prev);
    }
    setIsDragging(false);
    hasDraggedRef.current = false;
  }, []);

  const BUBBLE_SIZE = 56;
  const WINDOW_W = 380;
  const WINDOW_H = 520;
  const MARGIN = 12;

  const activeX = pos ? pos.x : window.innerWidth - 24 - BUBBLE_SIZE;
  const activeY = pos ? pos.y : window.innerHeight - 24 - BUBBLE_SIZE;
  const openAbove = activeY + BUBBLE_SIZE + WINDOW_H + MARGIN > window.innerHeight;
  const openLeft = activeX + WINDOW_W + MARGIN > window.innerWidth;

  const windowStyle = {
    width: Math.min(WINDOW_W, window.innerWidth - 24),
    height: Math.min(WINDOW_H, window.innerHeight * 0.7),
    ...(openAbove
      ? { bottom: window.innerHeight - activeY + MARGIN, top: 'auto' }
      : { top: activeY + BUBBLE_SIZE + MARGIN, bottom: 'auto' }),
    ...(openLeft
      ? { right: window.innerWidth - activeX - BUBBLE_SIZE, left: 'auto' }
      : { left: activeX, right: 'auto' })
  };

  const handleSendMessage = async (textToSend) => {
    const text = textToSend || inputValue.trim();
    if (!text || isLoading) return;

    setMessages((prev) => [...prev, { role: 'user', text }]);
    setInputValue('');
    setIsLoading(true);

    const historyPayload = messages.map((msg) => ({
      role: msg.role,
      parts: [{ text: msg.text }]
    }));

    try {
      const response = await fetch(getApiUrl('/api/ai-chat'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text, history: historyPayload })
      });

      const data = await response.json();
      if (response.ok) {
        const reply = data.response || 'No response received.';
        setIsMockMode(reply.includes('[Trinetra AI Assistant - Mock Mode]') || reply.includes('[AnonHub AI Assistant - Mock Mode]'));
        setMessages((prev) => [...prev, { role: 'model', text: reply }]);
      } else {
        setMessages((prev) => [...prev, { role: 'model', text: `**Error:** ${data.error || 'Failed to generate response.'}` }]);
      }
    } catch (err) {
      console.error('Failed to communicate with AI endpoint:', err);
      setMessages((prev) => [...prev, { role: 'model', text: '**Connection Error:** Could not connect to the backend AI assistant service.' }]);
    } finally {
      setIsLoading(false);
    }
  };

  const clearChat = () => {
    setMessages([{ role: 'model', text: 'Chat history cleared. How else can I assist your collaboration session?' }]);
  };

  const renderMessageContent = (text) => {
    if (!text) return '';
    const parts = text.split(/(```[\s\S]*?```)/g);
    return parts.map((part, index) => {
      if (part.startsWith('```') && part.endsWith('```')) {
        const code = part.slice(3, -3).replace(/^[a-zA-Z]+\n/, '');
        return (
          <pre key={index} className="my-2 overflow-x-auto rounded-lg border border-border bg-black/80 p-3 font-mono text-xs text-slate-100">
            <code>{code}</code>
          </pre>
        );
      }
      let line = part
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
      line = line.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
      line = line.replace(/`(.*?)`/g, '<code class="rounded bg-black/10 px-1 py-0.5 font-mono text-xs">$1</code>');
      line = line.replace(/^\*\s(.*)$/gm, '• $1');
      return (
        <span key={index}>
          {line.split('\n').map((l, i) => (
            <span key={i} dangerouslySetInnerHTML={{ __html: l }} className="block min-h-[8px]" />
          ))}
        </span>
      );
    });
  };

  const suggestions = [
    'Brainstorm dynamic coding ideas',
    'Explain CSS Flexbox vs Grid layout rules',
    'Draft a standard project README structure',
    'Write a bubble sort algorithm in JavaScript'
  ];

  if (!isFeatureVisible('ai.chatbot') || !can('ai.chatbot', 'USE')) {
    return null;
  }

  return (
    <>
      {/* Draggable Bubble Button */}
      <div
        ref={containerRef}
        className={`fixed z-[1200] touch-none select-none ${
          pos ? '' : isWorkspaceView ? 'right-4 bottom-[82px]' : 'right-6 bottom-6'
        } ${isDragging ? 'scale-105 cursor-grabbing' : 'cursor-grab'}`}
        style={pos ? { left: pos.x, top: pos.y } : undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <button
          type="button"
          className={`ai-chatbot-bubble pointer-events-none relative flex h-14 w-14 items-center justify-center rounded-full border border-white/20 bg-primary text-white shadow-xl transition-transform ${
            isOpen ? 'ring-4 ring-primary/30' : ''
          }`}
          title={isDragging ? 'Drag to reposition' : 'Chat with AI Copilot'}
          aria-label="Toggle AI Chatbot"
        >
          {isOpen ? <X size={24} /> : <Bot size={24} />}
          {!isOpen && (
            <span className="absolute -top-1 -right-1 rounded-full bg-surface px-1.5 py-0.5 text-[10px] font-bold text-primary shadow ring-1 ring-border">
              AI
            </span>
          )}
        </button>
      </div>

      {/* Floating Chat Window */}
      <div
        className={`ai-chatbot-window fixed z-[1199] flex flex-col overflow-hidden rounded-2xl border border-border bg-surface/95 shadow-2xl backdrop-blur-xl transition-all duration-200 ${
          isOpen ? 'pointer-events-auto scale-100 opacity-100' : 'pointer-events-none scale-95 opacity-0'
        }`}
        style={windowStyle}
        aria-hidden={!isOpen}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border bg-canvas/70 px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Sparkles size={16} className="text-primary" />
            <span>AI Copilot</span>
            <span
              className={`h-2 w-2 rounded-full ${isMockMode ? 'bg-amber-400' : 'bg-emerald-500'}`}
              title={isMockMode ? 'Mock Mode (API Key Missing)' : 'Live Mode (Connected)'}
            />
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={clearChat}
              title="Clear Chat History"
              aria-label="Clear chat history"
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border-none bg-transparent text-muted transition hover:bg-canvas hover:text-foreground"
            >
              <RefreshCw size={14} />
            </button>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              title="Minimize Panel"
              aria-label="Close AI Copilot"
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border-none bg-transparent text-muted transition hover:bg-canvas hover:text-foreground"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Messages */}
        <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-4">
          <div className="flex flex-col gap-2.5">
            {messages.map((msg, i) => (
              <div key={i} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                    msg.role === 'user'
                      ? 'bg-primary text-white'
                      : 'border border-border bg-canvas text-foreground'
                  }`}
                >
                  {renderMessageContent(msg.text)}
                </div>
              </div>
            ))}

            {isLoading && (
              <div className="flex justify-start">
                <div className="flex items-center gap-1.5 rounded-2xl border border-border bg-canvas px-4 py-3">
                  <span className="h-2 w-2 animate-bounce rounded-full bg-muted [animation-delay:-0.2s]" />
                  <span className="h-2 w-2 animate-bounce rounded-full bg-muted [animation-delay:-0.1s]" />
                  <span className="h-2 w-2 animate-bounce rounded-full bg-muted" />
                </div>
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          {messages.length === 1 && !isLoading && (
            <div className="mt-2 flex flex-col gap-2">
              <p className="m-0 text-xs font-medium text-muted">Suggestions</p>
              <div className="flex flex-wrap gap-1.5">
                {suggestions.map((prompt, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleSendMessage(prompt)}
                    className="cursor-pointer rounded-xl border border-border bg-canvas px-3 py-1.5 text-left text-xs font-medium text-foreground transition hover:border-primary/40 hover:bg-primary/5"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Input */}
        <div className="flex items-center gap-2 border-t border-border bg-canvas/70 px-3 py-2.5 pb-[max(10px,env(safe-area-inset-bottom,10px))]">
          <input
            type="text"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') handleSendMessage(); }}
            placeholder="Ask AI Copilot..."
            disabled={isLoading}
            className="flex-1 rounded-xl border border-border bg-surface px-3.5 py-2 text-base text-foreground outline-none transition focus:border-primary"
          />
          <button
            type="button"
            onClick={() => handleSendMessage()}
            disabled={isLoading || !inputValue.trim()}
            aria-label="Send message"
            className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border-none bg-primary text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Send size={16} />
          </button>
        </div>
      </div>
    </>
  );
}
