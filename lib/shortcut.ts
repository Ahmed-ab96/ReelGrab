import { randomUUID } from 'crypto';
import { APP_NAME } from './app-config';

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
  const downloadUuid = randomUUID().toUpperCase();
  const typeUuid = randomUUID().toUpperCase();
  const errorUuid = randomUUID().toUpperCase();
  const currentDateUuid = randomUUID().toUpperCase();
  const formattedDateUuid = randomUUID().toUpperCase();
  const renameUuid = randomUUID().toUpperCase();
  const conditionalGroupUuid = randomUUID().toUpperCase();
  const literal = `${baseUrl}/api/download?url=${OBJECT}&mode=${mode}`;
  const index = literal.indexOf(OBJECT);

  const actions: Array<Record<string, PlistValue>> = [
    {
      // The first action takes the shortcut input, i.e. the shared link.
      // Encoding it keeps `&` inside the link from breaking our query.
      WFWorkflowActionIdentifier: 'is.workflow.actions.urlencode',
      WFWorkflowActionParameters: {
        UUID: encodeUuid,
        WFInput: {
          WFSerializationType: 'WFTextTokenString',
          Value: {
            attachmentsByRange: {
              '{0, 1}': { Type: 'ExtensionInput' },
            },
            string: OBJECT,
          },
        },
      },
    },
    {
      WFWorkflowActionIdentifier: 'is.workflow.actions.downloadurl',
      WFWorkflowActionParameters: {
        UUID: downloadUuid,
        // Keep shortcut downloads in their own cooldown bucket so a recent
        // Safari/API check does not block the Share Sheet action.
        WFHTTPHeaders: { 'X-ReelGrab-Shortcut': '1' },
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
    {
      // API failures are JSON dictionaries while successful downloads are
      // media files. Check the result type before any save action can run.
      WFWorkflowActionIdentifier: 'is.workflow.actions.getitemtype',
      WFWorkflowActionParameters: {
        UUID: typeUuid,
        WFInput: {
          WFSerializationType: 'WFTextTokenAttachment',
          Value: {
            Type: 'ActionOutput',
            OutputName: 'Contents of URL',
            OutputUUID: downloadUuid,
          },
        },
      },
    },
    {
      WFWorkflowActionIdentifier: 'is.workflow.actions.conditional',
      WFWorkflowActionParameters: {
        GroupingIdentifier: conditionalGroupUuid,
        WFControlFlowMode: 0,
        WFCondition: 4,
        WFConditionalActionString: 'Dictionary',
        WFInput: {
          Type: 'Variable',
          Variable: {
            WFSerializationType: 'WFTextTokenAttachment',
            Value: {
              Type: 'ActionOutput',
              OutputName: 'Type',
              OutputUUID: typeUuid,
            },
          },
        },
      },
    },
    {
      WFWorkflowActionIdentifier: 'is.workflow.actions.getvalueforkey',
      WFWorkflowActionParameters: {
        UUID: errorUuid,
        WFGetDictionaryValueKey: 'error',
        WFInput: {
          WFSerializationType: 'WFTextTokenAttachment',
          Value: {
            Type: 'ActionOutput',
            OutputName: 'Contents of URL',
            OutputUUID: downloadUuid,
          },
        },
      },
    },
    {
      WFWorkflowActionIdentifier: 'is.workflow.actions.showresult',
      WFWorkflowActionParameters: {
        Text: {
          WFSerializationType: 'WFTextTokenString',
          Value: {
            attachmentsByRange: {
              '{0, 1}': {
                Type: 'ActionOutput',
                OutputName: 'Dictionary Value',
                OutputUUID: errorUuid,
              },
            },
            string: OBJECT,
          },
        },
      },
    },
    {
      WFWorkflowActionIdentifier: 'is.workflow.actions.conditional',
      WFWorkflowActionParameters: {
        GroupingIdentifier: conditionalGroupUuid,
        WFControlFlowMode: 1,
      },
    },
  ];

  if (mode === 'video') {
    actions.push({
      WFWorkflowActionIdentifier: 'is.workflow.actions.savetocameraroll',
      WFWorkflowActionParameters: {
        WFInput: {
          WFSerializationType: 'WFTextTokenAttachment',
          Value: {
            Type: 'ActionOutput',
            OutputName: 'Contents of URL',
            OutputUUID: downloadUuid,
          },
        },
      },
    });
    actions.push({
      WFWorkflowActionIdentifier: 'is.workflow.actions.notification',
      WFWorkflowActionParameters: {
        WFNotificationActionTitle: APP_NAME,
        WFNotificationActionBody: `${APP_NAME} finished. Check Photos.`,
      },
    });
  } else {
    const filenameTemplate = `${APP_NAME} - ${OBJECT}.mp3`;
    const dateIndex = filenameTemplate.indexOf(OBJECT);
    // Shortcuts drops the response filename on some devices, so give each save
    // an explicit local date-and-time name instead of its generic app name.
    actions.push({
      WFWorkflowActionIdentifier: 'is.workflow.actions.date',
      WFWorkflowActionParameters: {
        UUID: currentDateUuid,
        WFDateActionMode: 'Current Date',
      },
    });
    actions.push({
      WFWorkflowActionIdentifier: 'is.workflow.actions.format.date',
      WFWorkflowActionParameters: {
        UUID: formattedDateUuid,
        WFDateFormatStyle: 'Custom',
        WFDateFormat: 'Custom',
        WFDateFormatString: 'yyyy-MM-dd HH-mm-ss',
        WFDate: {
          WFSerializationType: 'WFTextTokenAttachment',
          Value: {
            Type: 'ActionOutput',
            OutputName: 'Date',
            OutputUUID: currentDateUuid,
          },
        },
      },
    });
    actions.push({
      WFWorkflowActionIdentifier: 'is.workflow.actions.setitemname',
      WFWorkflowActionParameters: {
        UUID: renameUuid,
        WFName: {
          WFSerializationType: 'WFTextTokenString',
          Value: {
            attachmentsByRange: {
              [`{${dateIndex}, 1}`]: {
                Type: 'ActionOutput',
                OutputName: 'Formatted Date',
                OutputUUID: formattedDateUuid,
              },
            },
            string: filenameTemplate,
          },
        },
        WFInput: {
          WFSerializationType: 'WFTextTokenAttachment',
          Value: {
            Type: 'ActionOutput',
            OutputName: 'Contents of URL',
            OutputUUID: downloadUuid,
          },
        },
      },
    });
    // Let the user choose where the timestamped audio file should be saved.
    actions.push({
      WFWorkflowActionIdentifier: 'is.workflow.actions.documentpicker.save',
      WFWorkflowActionParameters: {
        WFFileStorageService: 'iCloud Drive',
        WFAskWhereToSave: true,
        WFSaveFileOverwrite: false,
        WFInput: {
          WFSerializationType: 'WFTextTokenAttachment',
          Value: {
            Type: 'ActionOutput',
            OutputName: 'Set Name',
            OutputUUID: renameUuid,
          },
        },
      },
    });
    actions.push({
      WFWorkflowActionIdentifier: 'is.workflow.actions.notification',
      WFWorkflowActionParameters: {
        WFNotificationActionTitle: `${APP_NAME} Audio`,
        WFNotificationActionBody: 'Audio saved to Files.',
      },
    });
  }

  actions.push({
    WFWorkflowActionIdentifier: 'is.workflow.actions.conditional',
    WFWorkflowActionParameters: {
      GroupingIdentifier: conditionalGroupUuid,
      WFControlFlowMode: 2,
    },
  });

  return {
    WFWorkflowActions: actions,
    WFWorkflowClientRelease: '3.0',
    WFWorkflowClientVersion: '2700.0.4',
    WFWorkflowHasShortcutInputVariables: true,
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
      'WFStringContentItem',
    ],
  };
}

export function shortcutName(mode: ShortcutMode): string {
  return `${APP_NAME} ${mode === 'video' ? 'Video' : 'Audio'}`;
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

// The JSON form of the same service (documented for the open-source
// shortcut-signing-server protocol). Tried when the binary endpoint is refused,
// e.g. by a proxy in front of the deployment.
const SIGN_JSON_ENDPOINT = 'https://sign.shortcuty.app/sign';

const SIGN_HEADERS: Record<string, string> = {
  'User-Agent': 'ReelGrab/1.0 (https://github.com/Ahmed-ab96/ReelGrab)',
  Accept: 'application/octet-stream, application/json;q=0.9, */*;q=0.8',
};

type SignResult = { buffer: ArrayBuffer } | { failure: string };

function shorten(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max)}…` : value;
}

async function requestSigned(
  url: string,
  init: RequestInit
): Promise<SignResult> {
  const response = await fetch(url, {
    ...init,
    headers: { ...SIGN_HEADERS, ...(init.headers as Record<string, string>) },
    signal: AbortSignal.timeout(60_000),
    cache: 'no-store',
  });
  const buffer = await response.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  if (!response.ok) {
    const text = new TextDecoder()
      .decode(bytes.subarray(0, 300))
      .replace(/\s+/g, ' ')
      .trim();
    return { failure: shorten(`HTTP ${response.status} ${text}`.trim(), 140) };
  }

  // A signed shortcut is an Apple Encrypted Archive ("AEA1").
  const magic = String.fromCharCode(...bytes.subarray(0, 4));
  if (magic !== 'AEA1') {
    return { failure: 'the signer returned an unexpected file' };
  }
  return { buffer };
}

async function signOnce(plist: string, filename: string): Promise<ArrayBuffer> {
  const binary = await requestSigned(SIGN_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-Filename': filename,
    },
    body: plist,
  });
  if ('buffer' in binary) return binary.buffer;

  const json = await requestSigned(SIGN_JSON_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ shortcutName: filename, shortcut: plist }),
  });
  if ('buffer' in json) return json.buffer;

  throw new ShortcutSigningError(
    `Signing failed — ${binary.failure}. Fallback: ${json.failure}.`
  );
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
  if (/--preview\.freemilk\.app(?::\d+)?$/i.test(host)) {
    return Response.json(
      {
        error:
          'Shortcuts cannot access private FreeMilk previews. Publish ReelGrab and install a new shortcut from its public URL.',
      },
      { status: 409 }
    );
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
