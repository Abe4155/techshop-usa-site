// The shape every vision provider returns (also the JSON schema for the Anthropic tool).
export const ROLES = ['front_on', 'front', 'back', 'side', 'defect', 'identifier', 'accessories', 'box', 'screen_on', 'other'];

export const EXTRACT_TOOL = {
  name: 'record_device',
  description: 'Record what is visible in the photos and stated in the note for ONE device. Never guess an identifier: leave it out if not clearly legible.',
  input_schema: {
    type: 'object',
    required: ['device_type', 'photos'],
    properties: {
      device_type: { type: 'string', enum: ['phone', 'watch', 'tablet', 'laptop', 'board', 'other'] },
      brand: { type: ['string', 'null'] }, model: { type: ['string', 'null'] }, storage: { type: ['string', 'null'] }, color: { type: ['string', 'null'] },
      carrier_status: { type: ['string', 'null'], enum: ['unlocked', 'locked', 'unknown', null] },
      defects: { type: 'array', items: { type: 'string' } }, includes: { type: 'array', items: { type: 'string' } },
      battery_health: { type: ['integer', 'null'] }, working: { type: ['boolean', 'null'] },
      model_confidence: { type: 'number' },
      identifiers: { type: 'array', items: { type: 'object', required: ['kind', 'value', 'photo'], properties: {
        kind: { type: 'string', enum: ['imei', 'serial', 'meid'] }, value: { type: 'string' }, photo: { type: 'integer', description: 'index of the photo' },
        box: { type: 'object', description: 'normalised 0..1 box of the text', properties: { x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' } } } } } },
      personal_info: { type: 'array', description: 'names, phone numbers, emails, messages, account names visible on a lit screen', items: { type: 'object', required: ['photo', 'box'], properties: { photo: { type: 'integer' }, kind: { type: 'string' }, box: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' } } } } } },
      photos: { type: 'array', items: { type: 'object', required: ['index', 'role', 'device_in_frame'], properties: { index: { type: 'integer' }, role: { type: 'string', enum: ['front_on', 'front', 'back', 'side', 'defect', 'identifier', 'accessories', 'box', 'screen_on', 'other'] }, device_in_frame: { type: 'boolean' }, tilt_degrees: { type: 'number' } } } },
      disagreements: { type: 'array', description: 'places where the note and the photos disagree', items: { type: 'object', properties: { field: { type: 'string' }, note: { type: 'string' }, photos: { type: 'string' } } } },
    },
  },
};

export function emptyExtraction() {
  return { device_type: null, brand: null, model: null, storage: null, color: null, carrier_status: null, defects: [], includes: [], battery_health: null, working: null, model_confidence: 0, identifiers: [], personal_info: [], photos: [], disagreements: [], usage: { in: 0, out: 0, usd: 0 }, provider: 'none' };
}
