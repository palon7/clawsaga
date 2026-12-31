import { z } from 'zod';

// The CLI reads only the fields below to wait for and repeat activities.
// The server owns the rest of an activity, so it passes through untouched.
export const agentRunningActivitySchema = z.looseObject({
  kind: z.string(),
  activity_id: z.number(),
  started_at: z.string(),
  completes_at: z.string().optional(),
  arrives_at: z.string().optional(),
  time_limit_at: z.string().optional(),
  // The rest of a walk through several locations, after this segment.
  remaining_locations: z.array(z.string()).optional(),
  // When that walk reaches its last location.
  route_arrives_at: z.string().optional(),
});

export type AgentRunningActivity = z.infer<typeof agentRunningActivitySchema>;

export const agentLastResultSchema = z.looseObject({
  kind: z.string(),
  activity_id: z.number(),
  status: z.string().optional(),
  end_reason: z.string().optional(),
  output: z
    .looseObject({ item_id: z.string(), quantity: z.number() })
    .optional(),
  // A fishing cast that landed a fish.
  catch: z
    .looseObject({ item_id: z.string(), quantity: z.number() })
    .optional(),
  // Rare finds such as an old treasure map, alongside a harvest or cast.
  found_items: z
    .array(z.looseObject({ item_id: z.string(), quantity: z.number() }))
    .optional(),
  // The prize of a scratch card; 0 means no prize.
  prize_gold: z.number().optional(),
  ambush: z.looseObject({ activity_id: z.number() }).optional(),
  // A walk through several locations ended before its last one.
  route_stopped: z.looseObject({ reason: z.string() }).optional(),
});

export type AgentLastResult = z.infer<typeof agentLastResultSchema>;
