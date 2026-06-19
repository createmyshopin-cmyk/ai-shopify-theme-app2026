import { Inngest } from 'inngest';

export interface LayoutGenerateEventData {
  promptId: number;
  shopId: string;
  targetTemplate: string;
}

export interface StoreBuilderGenerateEventData {
  shopId: string;
  sessionId: string;
}

/** Typed event map for `inngest.send()` and function handlers. */
export type InngestEvents = {
  'app/layout.generate': {
    data: LayoutGenerateEventData;
  };
  'store.builder.generate': {
    data: StoreBuilderGenerateEventData;
  };
};

export const inngest = new Inngest({
  id: 'shopify-ai-template-generator',
  eventKey: process.env.INNGEST_EVENT_KEY,
});
