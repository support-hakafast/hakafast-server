/**
 * Admin pit-lane photo scan — lets a track admin photograph the physical pit
 * lanes and have Claude read back the visible kart numbers, front-to-back per
 * lane, so the admin can correct the on-screen order when it drifts from
 * reality (no transponder confirming placement).
 */
const Anthropic = require('@anthropic-ai/sdk');

let client = null;
function getClient() {
  if (!process.env.ANTHROPIC_API_KEY) return null;
  if (!client) client = new Anthropic();
  return client;
}

const MEDIA_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

function parseDataUrl(dataUrl) {
  const match = /^data:(image\/[a-zA-Z+]+);base64,(.+)$/.exec(dataUrl || '');
  if (!match) return null;
  const [, mediaType, data] = match;
  if (!MEDIA_TYPES.has(mediaType)) return null;
  return { mediaType, data };
}

function buildPrompt(lanes) {
  const laneList = lanes.map((l) => `- lane "${l.id}" (${l.name}): currently ${l.karts.length ? l.karts.join(', ') : 'empty'}`).join('\n');
  return `You are looking at a photo of a go-kart track's pit lanes. Each kart has a visible number on it (on the nose, side panel, or seat).

The software's current understanding of each lane, front-of-lane (exit) first:
${laneList}

Identify every kart number you can clearly read in the photo, and report the order they are physically sitting in within each lane, from the pit exit (front) to the back of the queue. If you cannot confidently match a kart to one of the listed lanes, put it in "unmatched". If you cannot read a number at all, skip it rather than guessing.

Only report numbers you can actually read in the image — do not infer or reuse the software's current order.`;
}

const RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    lanes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          laneId: { type: 'string' },
          kartOrder: { type: 'array', items: { type: 'integer' } },
        },
        required: ['laneId', 'kartOrder'],
        additionalProperties: false,
      },
    },
    unmatched: { type: 'array', items: { type: 'integer' } },
    notes: { type: 'string' },
  },
  required: ['lanes', 'unmatched', 'notes'],
  additionalProperties: false,
};

async function scanPitPhoto({ imageDataUrl, lanes }) {
  const anthropic = getClient();
  if (!anthropic) return { success: false, error: 'vision_not_configured' };

  const parsed = parseDataUrl(imageDataUrl);
  if (!parsed) return { success: false, error: 'invalid_image' };

  let response;
  try {
    response = await anthropic.messages.create({
      model: 'claude-opus-4-8',
      max_tokens: 2048,
      output_config: { format: { type: 'json_schema', schema: RESPONSE_SCHEMA } },
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: parsed.mediaType, data: parsed.data } },
          { type: 'text', text: buildPrompt(lanes) },
        ],
      }],
    });
  } catch (err) {
    return { success: false, error: 'vision_request_failed', message: err.message };
  }

  if (response.stop_reason === 'refusal') {
    return { success: false, error: 'vision_refused' };
  }

  const textBlock = response.content.find((b) => b.type === 'text');
  if (!textBlock) return { success: false, error: 'empty_response' };

  let parsedResult;
  try {
    parsedResult = JSON.parse(textBlock.text);
  } catch {
    return { success: false, error: 'unparseable_response' };
  }

  return { success: true, result: parsedResult };
}

module.exports = { scanPitPhoto };
