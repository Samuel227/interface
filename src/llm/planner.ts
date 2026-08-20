import type { ActionType } from "../core/types.js";
import type { InteractiveElement } from "../surface/webSurface.js";

export interface PlannerState {
  goal: string;
  url: string;
  title: string;
  bodyText: string;
  elements: Array<Pick<InteractiveElement, "id" | "role" | "name">>;
  memory: string[];
}

export interface PlannerDecision {
  thought: string;
  action: ActionType | "complete" | "escalate";
  elementId?: string;
  value?: string;
  reason: string;
}

export interface Planner {
  modelName: string;
  decide(state: PlannerState): Promise<PlannerDecision>;
}

export class OpenAIPlanner implements Planner {
  readonly modelName: string;
  private apiKey: string;
  private baseUrl: string;

  constructor(opts: { apiKey: string; modelName: string; baseUrl?: string }) {
    this.apiKey = opts.apiKey;
    this.modelName = opts.modelName;
    this.baseUrl = opts.baseUrl ?? "https://api.openai.com/v1";
  }

  async decide(state: PlannerState): Promise<PlannerDecision> {
    const prompt = [
      "You are a browser-computer-use planner.",
      "Return JSON only with fields: thought, action, elementId, value, reason.",
      "Allowed actions: goto,click,type,press,extract,wait,complete,escalate.",
      "Do not invent elementId. Use only from list.",
      `Goal: ${state.goal}`,
      `URL: ${state.url}`,
      `Title: ${state.title}`,
      `BodyText: ${state.bodyText.slice(0, 1500)}`,
      `Elements: ${JSON.stringify(state.elements)}`,
      `Recent memory: ${JSON.stringify(state.memory.slice(-6))}`
    ].join("\n");

    const res = await fetch(`${this.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: this.modelName,
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [{ role: "user", content: prompt }]
      })
    });

    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Planner API failed: ${res.status} ${body}`);
    }

    const payload = (await res.json()) as {
      choices: Array<{ message: { content: string } }>;
    };
    const raw = payload.choices[0]?.message?.content;
    if (!raw) {
      throw new Error("Planner returned empty response");
    }
    return JSON.parse(raw) as PlannerDecision;
  }
}

export class HeuristicPlanner implements Planner {
  readonly modelName = "heuristic-fallback";

  async decide(state: PlannerState): Promise<PlannerDecision> {
    const text = state.bodyText.toLowerCase();
    const find = (needle: string) => state.elements.find((e) => e.name.toLowerCase().includes(needle));

    if (text.includes("member lookup") && find("member id")) {
      return {
        thought: "Need to enter member id",
        action: "type",
        elementId: find("member id")?.id,
        value: "{{memberId}}",
        reason: "Populate lookup field"
      };
    }

    if (text.includes("member lookup") && find("lookup")) {
      return {
        thought: "Submit lookup",
        action: "click",
        elementId: find("lookup")?.id,
        reason: "Open member details"
      };
    }

    if (text.includes("record not found")) {
      return {
        thought: "Business outcome reached",
        action: "complete",
        reason: "No member exists"
      };
    }

    if (text.includes("savings balance")) {
      return {
        thought: "Extract balance text",
        action: "extract",
        elementId: find("savings balance")?.id ?? state.elements[0]?.id,
        reason: "Collect output"
      };
    }

    if (text.includes("savings balance")) {
      return {
        thought: "Done",
        action: "complete",
        reason: "Goal reached"
      };
    }

    return {
      thought: "Need to wait",
      action: "wait",
      value: "500",
      reason: "Allow page transition"
    };
  }
}
