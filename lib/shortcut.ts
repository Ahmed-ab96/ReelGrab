import { randomUUID } from 'crypto';

export type ShortcutMode = 'video' | 'audio';

// Shortcuts text templates hold variables as the object replacement character,
// with the variable described in attachmentsByRange at that character's index.
const OBJECT = '\uFFFC';

// Since iOS 15 the Shortcuts app only imports signed shortcut files, so the
// generated workflow is sent to Shortcuty's free signing service (documented
// at github.com/Shortcuty/Signing-Server-API-Documentation) and the signed
// copy is what gets served.
const SIGN_ENDPOINT = 'https://sign.shortcuty.app/api/v1/sign';
const SIGNED_TTL_MS = 6 * 60 * 60 * 1000;

type PlistValue =
  | string
  | number
  | boolean
  | PlistValue[]
  | { [key: string]: PlistValue };

function xmlEscape(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function toXml(value: PlistValue, indent: string): string {
  if (typeof value === 'boolean') {
    return `${indent}<${value ? 'true' : 'false'}/>`;
  }
  if (typeof value === 'number') {
    return Number.isInteger(value)
      ? `${indent}<integer>${value}</integer>`
      : `${indent}<real>${value}</real>`;
  }
  if (typeof value === 'string') {
    return `${indent}<string>${xmlEscape(value)}</string>`;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return `${indent}<array/>`;
    const body = value.map((item) => toXml(item, `${indent}\t`)).join('\n');
    return `${indent}<array>\n${body}\n${indent}</array>`;
  }
  const entries = Object.entries(value);
  if (entries.length === 0) return `${indent}<dict/>`;
  const body = entries
    .map(
      ([key, item]) =>
        `${indent}\t<key>${xmlEscape(key)}</key>\n${toXml(item, `${indent}\t`)}`
    )
    .join('\n');
  return `${indent}<dict>\n${body}\n${indent}</dict>`;
}

/**
 * Build the workflow dictionary for a Share-Sheet shortcut: it takes the
 * shared link, URL-encodes it, downloads the finished file from this
 * deployment's /api/download, and saves it (Photos for video, Files for
 * audio). The key set mirrors what the proven open-source generators emit —
 * anything extra risks the importer rejecting the file.
 */
export function buildShortcutWorkflow(
  baseUrl: string,
  mode: ShortcutMode
): Record<string, PlistValue> {
  // Shortcuts expects uppercase UUIDs on action references.
  const encodeUuid = randomUUID().toUpperCase();
  const literal = `${baseUrl}/api/download?url=${OBJECT}&mode=${mode}`;
  const index = literal.indexOf(OBJECT);

  const actions: Array<Record<string, PlistValue>> = [
    {
      // The first action takes the shortcut input, i.e. the shared link.
      // Encoding it keeps `&` inside the link from breaking our query.
      WFWorkflowActionIdentifier: 'is.workflow.actions.urlencode',
      WFWorkflowActionParameters: { UUID: encodeUuid },
    },
    {
      WFWorkflowActionIdentifier: 'is.workflow.actions.downloadurl',
      WFWorkflowActionParameters: {
        WFURL: {
          Value: {
            // The range key is Apple's "{index, length}" form — anything else
            // and the token is dropped, leaving Get Contents of URL with no
            // URL at all.
            attachmentsByRange: {
              [`{${index}, 1}`]: {
                Type: 'ActionOutput',
                OutputName: 'URL',
                OutputUUID: encodeUuid,
              },
            },
            string: literal,
          },
          WFSerializationType: 'WFTextTokenString',
        },
      },
    },
  ];

  if (mode === 'video') {
    actions.push({
      WFWorkflowActionIdentifier: 'is.workflow.actions.savetocameraroll',
      WFWorkflowActionParameters: {},
    });
    actions.push({
      WFWorkflowActionIdentifier: 'is.workflow.actions.notification',
      WFWorkflowActionParameters: {
        WFNotificationActionTitle: 'ReelGrab',
        WFNotificationActionBody: 'Saved to Photos.',
      },
    });
  } else {
    // MP3s cannot go into Photos — ask where to save them in Files instead.
    actions.push({
      WFWorkflowActionIdentifier: 'is.workflow.actions.documentpicker.save',
      WFWorkflowActionParameters: { WFAskWhereToSave: true },
    });
  }

  return {
    WFWorkflowActions: actions,
    WFWorkflowClientRelease: '3.0',
    WFWorkflowClientVersion: '2700.0.4',
    WFWorkflowHasOutputFallback: false,
    WFWorkflowMinimumClientVersionString: '900',
    WFWorkflowMinimumClientVersion: 900,
    WFWorkflowName: shortcutName(mode),
    WFWorkflowIcon: {
      WFWorkflowIconStartColor: 4289379276,
      WFWorkflowIconGlyphNumber: 59803,
    },
    WFWorkflowImportQuestions: [],
    WFWorkflowOutputContentItemClasses: [],
    WFWorkflowTypes: ['ActionExtension'],
    WFWorkflowInputContentItemClasses: [
      'WFURLContentItem',
      'WFTextContentItem',
    ],
  };
}

export function shortcutName(mode: ShortcutMode): string {
  return mode === 'video' ? 'ReelGrab Video' : 'ReelGrab Audio';
}

export function buildShortcutPlist(baseUrl: string, mode: ShortcutMode): string {
  const workflow = buildShortcutWorkflow(baseUrl, mode);
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    toXml(workflow, '\t'),
    '</plist>',
    '',
  ].join('\n');
}

export class ShortcutSigningError extends Error {}

async function signOnce(plist: string, filename: string): Promise<ArrayBuffer> {
  const response = await fetch(SIGN_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-Filename': filename,
    },
    body: plist,
    signal: AbortSignal.timeout(60_000),
    cache: 'no-store',
  });
  const buffer = await response.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  if (!response.ok) {
    let message = `Signing failed (${response.status}).`;
    try {
      const body = JSON.parse(new TextDecoder().decode(bytes)) as {
        error?: { message?: string };
      };
      if (body?.error?.message) message = body.error.message;
    } catch {
      // Not JSON — keep the status-only message.
    }
    throw new ShortcutSigningError(message);
  }

  // A signed shortcut is an Apple Encrypted Archive ("AEA1").
  const magic = String.fromCharCode(...bytes.subarray(0, 4));
  if (magic !== 'AEA1') {
    throw new ShortcutSigningError(
      'The signing service returned an unexpected file.'
    );
  }
  return buffer;
}

const signedCache = new Map<string, { bytes: ArrayBuffer; at: number }>();
const inFlight = new Map<string, Promise<ArrayBuffer>>();

/**
 * Sign the workflow for this base URL and mode, caching the result in the
 * function instance so the signing service is called once per deployment.
 */
export async function getSignedShortcut(
  baseUrl: string,
  mode: ShortcutMode
): Promise<ArrayBuffer> {
  const key = `${baseUrl}|${mode}`;
  const cached = signedCache.get(key);
  if (cached && Date.now() - cached.at < SIGNED_TTL_MS) return cached.bytes;

  let pending = inFlight.get(key);
  if (!pending) {
    const filename = `ReelGrab ${mode === 'video' ? 'Video' : 'Audio'}.shortcut`;
    pending = signOnce(buildShortcutPlist(baseUrl, mode), filename)
      .then((bytes) => {
        signedCache.set(key, { bytes, at: Date.now() });
        return bytes;
      })
      .finally(() => inFlight.delete(key));
    inFlight.set(key, pending);
  }
  return pending;
}

/**
 * Handles both /api/shortcut and /api/shortcut/<anything>.shortcut — the
 * Shortcuts importer only accepts URLs whose file ends in .shortcut, so the
 * page links to the filename form.
 */
export async function serveShortcutFile(request: Request): Promise<Response> {
  const { searchParams } = new URL(request.url);
  const mode: ShortcutMode =
    searchParams.get('mode') === 'audio' ? 'audio' : 'video';

  const forwardedHost = request.headers
    .get('x-forwarded-host')
    ?.split(',')[0]
    ?.trim();
  const host = forwardedHost || request.headers.get('host');
  if (!host) {
    return Response.json({ error: 'Unknown host.' }, { status: 400 });
  }
  const proto =
    request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() ?? 'https';

  try {
    const bytes = await getSignedShortcut(`${proto}://${host}`, mode);
    return new Response(bytes, {
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${shortcutName(mode)}.shortcut"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    const message =
      err instanceof ShortcutSigningError
        ? err.message
        : 'Could not sign the shortcut right now — try again in a moment.';
    return Response.json({ error: message }, { status: 502 });
  }
}
