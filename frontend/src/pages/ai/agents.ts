import {
  Bot, BrainCircuit, FileSignature, FlaskConical, MessageSquareWarning, MessagesSquare, RefreshCcwDot, ScrollText, ShieldQuestion, Wand2,
  type LucideIcon,
} from 'lucide-react'

export interface AgentMeta { icon: LucideIcon; label: string; hint: string; placeholder?: string; examples?: string[]; emptyTitle?: string; emptyBody?: string }

/** Presentation for the ten Claude agents (behaviour lives on the server). */
export const AGENT_META: Record<string, AgentMeta> = {
  copilot: { icon: MessagesSquare, label: 'Dispatch Copilot', hint: 'Chat with tools for every feature',
    placeholder: 'Ask about a trip, a place, a load…',
    examples: ['Is it safe to haul 42,000 lb from Chicago to Denver tomorrow at 8am UTC?', 'What is the wind risk in Cheyenne over the next 24 hours for 35,000 lb?', 'Explain the load rules in one paragraph.'],
    emptyTitle: 'Your dispatch copilot', emptyBody: 'It plans trips, reads live forecasts, explains risk and runs the deep-learning lab — every number comes from a tool call.' },
  trip_planner: { icon: Wand2, label: 'NL Trip Planner', hint: 'Describe a haul in plain English',
    placeholder: 'e.g. Haul 38k lb from Dallas to Oklahoma City tomorrow at 6am Central',
    examples: ['Haul 38,000 lb from Dallas, TX to Oklahoma City tomorrow at 06:00 UTC', 'Empty truck, Salt Lake City to Boise, leaving in 3 hours', '44k lb Kansas City to Omaha this evening at 22:00 UTC'],
    emptyTitle: 'Plan in plain language', emptyBody: 'The agent geocodes the places, runs the full analysis on live weather and reports the recommendation.' },
  briefing: { icon: ScrollText, label: 'Driver Briefing', hint: 'Pre-departure briefing', emptyTitle: 'Driver briefing', emptyBody: 'A mile-by-mile briefing of the chosen route, written from the analysis.' },
  hazard_explainer: { icon: MessageSquareWarning, label: 'Hazard Explainer', hint: 'Why each stretch got its level', emptyTitle: 'Hazard explainer', emptyBody: 'Which factor governs each hazardous stretch, and how close it is to the next band.' },
  what_if: { icon: FlaskConical, label: 'What-If Agent', hint: 'Best departure time and load', emptyTitle: 'What-if scenarios', emptyBody: 'The agent tests later departures and other loads, then recommends the safest plan.' },
  driver_alert: { icon: Bot, label: 'Driver Alert Drafter', hint: 'SMS and email for the driver', emptyTitle: 'Driver alerts', emptyBody: 'A ready-to-send SMS and email built from the analysis.' },
  policy: { icon: ShieldQuestion, label: 'Safety Policy Q&A', hint: 'Ask about thresholds and rules',
    examples: ['What level is 47 mph wind with a 32,000 lb load?', 'Why is 0.50 in/hr rain HIGH and not SEVERE?', 'How do snow and wind combine?'],
    emptyTitle: 'Safety policy assistant', emptyBody: 'Answers come from the official thresholds and the live risk calculator.' },
  decision_memo: { icon: FileSignature, label: 'Decision Memo', hint: 'Formal route decision record', emptyTitle: 'Decision memo', emptyBody: 'A dispatch decision memo comparing every route and recording the choice.' },
  live_recheck: { icon: RefreshCcwDot, label: 'Live Re-check', hint: 'What changed since the analysis', emptyTitle: 'Live re-check', emptyBody: 'Fetches the latest forecast for every checkpoint and reports what changed.' },
  dl_analyst: { icon: BrainCircuit, label: 'Deep-Learning Analyst', hint: 'Neural outlook in plain words', emptyTitle: 'Deep-learning analyst', emptyBody: 'Trains the neural lab for a place and explains it for a driver, with each model’s skill.' },
}
export const AGENT_ORDER = ['copilot', 'trip_planner', 'briefing', 'hazard_explainer', 'what_if', 'driver_alert', 'policy', 'decision_memo', 'live_recheck', 'dl_analyst']
