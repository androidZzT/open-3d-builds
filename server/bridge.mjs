#!/usr/bin/env node
/**
 * server/bridge.mjs — Zero-dependency local Studio server + agy / codex AI CAD Bridge.
 *
 * - Listens ONLY on 127.0.0.1 (default port 8799)
 * - Serves Open 3D Builds Studio (index.html) and generated STL builds
 * - Connects directly to your already-authenticated local `agy` (Antigravity CLI)
 *   and `codex` (OpenAI Codex CLI) accounts using documented non-interactive flags
 * - Runs generated pure-Python `cad_kit.py` scripts in an isolated build folder,
 *   verifies watertightness, auto-repairs on error, and streams progress via SSE.
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, execFile } from 'node:child_process';
import crypto from 'node:crypto';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SERVER_DIR = __dirname;
const BUILDS_DIR = path.join(ROOT, 'builds');
const SCRATCH_DIR = path.join(BUILDS_DIR, '_scratch');
const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT || 8799);

fs.mkdirSync(SCRATCH_DIR, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.stl': 'application/octet-stream',
  '.3mf': 'application/octet-stream',
  '.py': 'text/plain; charset=utf-8',
};

// In-memory session store for multi-turn iterative CAD edits
const sessions = new Map();

// Cached provider discovery
let providerCache = null;
let providerCacheTs = 0;

function execFileAsync(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: 12000, maxBuffer: 2 * 1024 * 1024, ...opts }, (err, stdout, stderr) => {
      resolve({ ok: !err, code: err ? err.code : 0, stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

async function discoverProviders(force = false) {
  if (!force && providerCache && Date.now() - providerCacheTs < 120_000) {
    return providerCache;
  }

  const [agyBin, codexBin] = await Promise.all([
    execFileAsync('which', ['agy']),
    execFileAsync('which', ['codex']),
  ]);

  const agyPath = agyBin.ok ? agyBin.stdout.trim() : '';
  const codexPath = codexBin.ok ? codexBin.stdout.trim() : '';

  const providers = {
    agy: {
      id: 'agy',
      name: 'Antigravity (agy)',
      available: Boolean(agyPath),
      binary: agyPath ? 'agy' : null,
      authStatus: agyPath ? 'Local CLI ready' : 'Not installed',
      defaultModel: 'gemini-4-neon-medium',
      models: [
        { id: 'gemini-4-neon-medium', label: 'Gemini Neon (Medium)' },
        { id: 'gemini-4-neon-high', label: 'Gemini Neon (High)' },
        { id: 'gemini-4-carbon-medium', label: 'Gemini Carbon (Medium)' },
        { id: 'claude-sonnet-5-5-medium', label: 'Claude Sonnet 5.5 (Medium)' },
      ],
    },
    codex: {
      id: 'codex',
      name: 'Codex (codex)',
      available: Boolean(codexPath),
      binary: codexPath ? 'codex' : null,
      authStatus: codexPath ? 'Checking...' : 'Not installed',
      defaultModel: 'default',
      models: [
        { id: 'default', label: 'Account Default' },
        { id: 'gpt-5.4', label: 'GPT-5.4' },
        { id: 'gpt-5.3-codex', label: 'GPT-5.3 Codex' },
        { id: 'o3', label: 'o3' },
      ],
    },
  };

  const checks = [];
  if (agyPath) {
    checks.push(
      execFileAsync(agyPath, ['models'], { timeout: 10000 }).then((r) => {
        if (r.ok) {
          const parsed = r.stdout
            .split('\n')
            .map((l) => l.trim())
            .filter((l) => l && !l.startsWith('Fetching') && l.includes('\t'))
            .map((l) => {
              const [id, ...rest] = l.split('\t');
              return { id: id.trim(), label: rest.join(' ').trim() || id.trim() };
            });
          if (parsed.length > 0) {
            providers.agy.models = parsed;
            const preferred =
              parsed.find((m) => m.id === 'gemini-4-neon-medium') ||
              parsed.find((m) => m.id === 'gemini-4-neon-high') ||
              parsed[0];
            providers.agy.defaultModel = preferred.id;
            providers.agy.authStatus = `Ready · ${parsed.length} models`;
          }
        }
      })
    );
  }

  if (codexPath) {
    checks.push(
      execFileAsync(codexPath, ['login', 'status'], { timeout: 8000 }).then((r) => {
        const text = (r.stdout + ' ' + r.stderr).trim();
        if (r.ok && /logged in/i.test(text)) {
          providers.codex.authStatus = text.split('\n')[0].trim();
        } else {
          providers.codex.available = false;
          providers.codex.authStatus = text || 'Not logged in (run `codex login`)';
        }
      })
    );
  }

  await Promise.all(checks);
  providerCache = providers;
  providerCacheTs = Date.now();
  return providers;
}

const CAD_SYSTEM_INSTRUCTIONS = `You are an expert parametric 3D industrial designer inside Open 3D Builds Studio.
Your ONLY job is to design 3D-printable multi-part models using our pure-Python \`cad_kit\` library.

HARD RULES:
1. DO NOT call any tools, DO NOT write files, DO NOT run shell commands. Output plain text ONLY.
2. Reply in the SAME language as the user's request (Chinese if user writes Chinese, English if English).
3. First write a brief 2-4 line design summary (dimensions in mm, part breakdown, print tips).
4. Then output EXACTLY ONE fenced \`\`\`python code block that uses \`import cad_kit as ck\` and ends with \`proj.export()\`.
5. Keep total bounding box inside 180 x 180 x 160 mm (CoreXY build plate). Design 2 to 6 distinct, visually detailed, snap-fit/modular parts with intentional contrasting colors (e.g. matte charcoal #232833, silk gold #E0B253, brushed silver #9AA5B4, slate blue #3B82F6, terracotta #C86D51, emerald #10B981, ivory #E8E3D5).
6. For mating holes/pegs/slots, leave 0.30-0.40 mm radial clearance so parts print cleanly with no supports.
7. NEVER import subprocess, os.system, shutil, socket, urllib, requests, or call open()/eval()/exec(). Only use \`math\` and \`cad_kit\`.

CAD_KIT API CHEAT SHEET (all meshes are guaranteed watertight):
- \`ck.box(w, d, h, center_xy=True)\` — solid box resting on Z=0..h
- \`ck.rounded_box(w, d, h, r=3.0)\` — box with rounded vertical corners, Z=0..h
- \`ck.cylinder(r, h, segs=48)\` — solid cylinder, Z=0..h
- \`ck.tube(r_outer, r_inner, h, segs=48)\` — hollow cylinder/ring, Z=0..h
- \`ck.frustum(r_bottom, r_top, h, segs=48)\` / \`ck.cone(r, h)\` — cone or tapered cylinder, Z=0..h
- \`ck.sphere(r, segs=24, rings=16)\` — sphere resting on Z=0..2r
- \`ck.torus(major_r, minor_r, segs=40, tube_segs=20)\` — flat torus resting on Z=0..2*minor_r
- \`ck.hex_prism(flat_to_flat, h)\` — hexagonal prism, Z=0..h
- \`ck.gear(teeth=16, module=2.0, thickness=6.0, bore_r=0.0)\` — printable spur gear, Z=0..thickness
- \`ck.extrude_polygon(outer_pts, h, holes=None, z0=0.0)\` — extrude any 2D polygon [(x,y),...] with optional list of hole polygons!
  Helper 2D polygons: \`ck.circle_pts(r, segs=48, cx=0, cy=0)\`, \`ck.rect_pts(w, d, cx=0, cy=0)\`, \`ck.rounded_rect_pts(w, d, r=3.0, cx=0, cy=0)\`, \`ck.regular_polygon_pts(r, sides=6, cx=0, cy=0, rot_deg=0)\`
- \`ck.loft_rings(rings_3d)\` — loft through 2+ equal-length CCW 3D point rings
- Mesh transforms (chainable, return new Mesh):
  \`m.translate(dx, dy, dz)\`, \`m.rotate_x(deg)\`, \`m.rotate_y(deg)\`, \`m.rotate_z(deg)\`, \`m.scale(sx, sy, sz)\`, \`m.mirror_x()\`, \`m.mirror_y()\`, \`m1 + m2\` (combine sub-shapes into one part)
- Project assembly & export:
  \`\`\`python
  import math
  import cad_kit as ck

  proj = ck.BuildProject(title="Model Name", subtitle="Short spec")
  # Build each part positioned in its ASSEMBLED world coordinates (in mm)!
  # add_part automatically centers & drops the STL onto Z=0 for CoreXY printing
  # while saving the authored world coordinates for Step 2 Snap-Fit Assembly.
  proj.add_part(
      "Base Chassis",
      base_mesh,
      color="#232833",
      explode_vec=(0, 0, 0),
      step_note="Place main base on workbench",
  )
  proj.add_part(
      "Top Accent Plate",
      top_mesh,
      color="#E0B253",
      explode_vec=(0, 0, 28),
      step_note="Drop accent plate onto locating pins",
  )
  proj.export()
  \`\`\`
IMPORTANT: Avoid overlapping non-manifold touching seams when combining sub-shapes with \`+\`; give overlapping sub-shapes at least 0.2mm overlap or keep distinct parts as separate \`add_part(...)\` calls.`;

function buildFullPrompt(userPrompt, session) {
  let ctx = CAD_SYSTEM_INSTRUCTIONS + '\n\n';
  if (session && session.lastCode) {
    ctx += `CURRENT MODEL CONTEXT (the user wants to iterate on or modify this existing build):\n`;
    if (session.lastManifest) {
      ctx += `Title: ${session.lastManifest.title} (${session.lastManifest.part_count} parts, ${session.lastManifest.total_triangles} tris, ~${session.lastManifest.est_grams}g PLA)\n`;
    }
    ctx += '```python\n' + session.lastCode + '\n```\n\n';
  }
  if (session && session.history && session.history.length > 0) {
    const recent = session.history.slice(-4);
    ctx += 'RECENT CONVERSATION:\n';
    for (const h of recent) {
      ctx += `${h.role === 'user' ? 'User' : 'Designer'}: ${h.summary}\n`;
    }
    ctx += '\n';
  }
  ctx += `USER REQUEST:\n${userPrompt}\n`;
  return ctx;
}

function extractPythonCode(text) {
  if (!text) return null;
  const matches = [...text.matchAll(/```(?:python|py)\s*\n([\s\S]*?)```/gi)];
  if (matches.length === 0) return null;
  // Prefer the block that contains cad_kit or BuildProject
  for (let i = matches.length - 1; i >= 0; i--) {
    if (/cad_kit|BuildProject/.test(matches[i][1])) {
      return matches[i][1].trim();
    }
  }
  return matches[matches.length - 1][1].trim();
}

function stripCodeBlocks(text) {
  return String(text || '')
    .replace(/```(?:python|py|json)?\s*\n[\s\S]*?```/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const FORBIDDEN_PATTERNS = [
  /\bimport\s+(?:subprocess|shutil|socket|urllib|http|requests|ctypes|multiprocessing|pty)\b/,
  /\bfrom\s+(?:subprocess|shutil|socket|urllib|http|requests|ctypes)\s+import\b/,
  /\bos\.(?:system|popen|remove|unlink|rmdir|exec|spawn)/,
  /\b(?:__import__|eval|exec|compile)\s*\(/,
  /\bopen\s*\(/,
];

function validatePythonSafety(code) {
  for (const re of FORBIDDEN_PATTERNS) {
    if (re.test(code)) {
      return `Blocked unsafe pattern in generated CAD script: ${re}`;
    }
  }
  if (!/\.export\s*\(/.test(code)) {
    return 'Generated CAD script did not call proj.export()';
  }
  return null;
}

function runAgyPrompt({ prompt, model, onDelta, onStatus }) {
  return new Promise((resolve, reject) => {
    const args = ['--output-format', 'stream-json', '--disable-slash-commands', '--effort', 'medium'];
    if (model && model !== 'default') {
      args.push('--model', model);
    }
    args.push('-p', prompt);

    const child = spawn('agy', args, {
      cwd: SCRATCH_DIR,
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let buf = '';
    let stderr = '';
    let fullText = '';
    let finalResponse = '';
    let conversationId = null;

    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error('Antigravity (agy) timed out after 150s'));
    }, 150_000);

    child.stdout.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      const lines = buf.split('\n');
      buf = lines.pop() || '';
      for (const line of lines) {
        const s = line.trim();
        if (!s || !s.startsWith('{')) continue;
        try {
          const ev = JSON.parse(s);
          if (ev.conversation_id) conversationId = ev.conversation_id;
          if (ev.event === 'step_update' && ev.step_update) {
            const su = ev.step_update;
            if (su.step_type === 'agent_response' && su.text_delta) {
              fullText += su.text_delta;
              if (onDelta) onDelta(su.text_delta);
            } else if (su.step_type === 'thought' && onStatus) {
              onStatus('thinking', 'Antigravity is designing geometry...');
            }
          } else if (ev.event === 'result' && ev.result) {
            if (ev.result.response) finalResponse = ev.result.response;
            if (ev.result.conversation_id) conversationId = ev.result.conversation_id;
          }
        } catch {
          // Ignore non-JSON lines
        }
      }
    });

    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });

    child.on('error', (err) => {
      clearTimeout(timer);
      reject(new Error(`Failed to spawn agy: ${err.message}`));
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      const response = (finalResponse || fullText).trim();
      if (code !== 0 && !response) {
        reject(new Error(`agy exited with code ${code}: ${stderr.slice(0, 400)}`));
        return;
      }
      resolve({ response, providerSessionId: conversationId });
    });
  });
}

function runCodexPrompt({ prompt, model, onDelta, onStatus }) {
  return new Promise((resolve, reject) => {
    const args = [
      'exec',
      '--ignore-user-config',
      '--sandbox',
      'read-only',
      '--skip-git-repo-check',
      '--ephemeral',
      '--json',
      '-C',
      SCRATCH_DIR,
    ];
    if (model && model !== 'default') {
      args.push('-m', model);
    }
    args.push(prompt);

    const child = spawn('codex', args, {
      cwd: SCRATCH_DIR,
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let buf = '';
    let stderr = '';
    let lastAgentText = '';
    let threadId = null;

    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error('Codex timed out after 150s'));
    }, 150_000);

    child.stdout.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      const lines = buf.split('\n');
      buf = lines.pop() || '';
      for (const line of lines) {
        const s = line.trim();
        if (!s || !s.startsWith('{')) continue;
        try {
          const ev = JSON.parse(s);
          if (ev.type === 'thread.started' && ev.thread_id) {
            threadId = ev.thread_id;
            if (onStatus) onStatus('thinking', 'Codex is designing parametric CAD...');
          } else if (ev.type === 'item.completed' && ev.item) {
            if (ev.item.type === 'agent_message' && ev.item.text) {
              lastAgentText = ev.item.text;
              if (onDelta) onDelta(ev.item.text);
            } else if (ev.item.type === 'reasoning' && onStatus) {
              onStatus('thinking', 'Codex is computing clearances & parts...');
            }
          }
        } catch {
          // Ignore non-JSON lines
        }
      }
    });

    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });

    child.on('error', (err) => {
      clearTimeout(timer);
      reject(new Error(`Failed to spawn codex: ${err.message}`));
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      const response = lastAgentText.trim();
      if (code !== 0 && !response) {
        reject(new Error(`codex exited with code ${code}: ${stderr.slice(0, 400)}`));
        return;
      }
      resolve({ response, providerSessionId: threadId });
    });
  });
}

function executeCadScript(code, buildDir) {
  return new Promise((resolve) => {
    fs.mkdirSync(buildDir, { recursive: true });
    const scriptPath = path.join(buildDir, 'generate.py');
    fs.writeFileSync(scriptPath, code, 'utf8');

    const child = spawn('python3', [scriptPath], {
      cwd: buildDir,
      env: {
        ...process.env,
        PYTHONPATH: SERVER_DIR,
        OPEN_3D_OUT_DIR: buildDir,
        PYTHONDONTWRITEBYTECODE: '1',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      resolve({ ok: false, error: 'CAD script timed out (>25s)', stdout, stderr });
    }, 25_000);

    child.stdout.on('data', (c) => (stdout += c.toString('utf8')));
    child.stderr.on('data', (c) => (stderr += c.toString('utf8')));
    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({ ok: false, error: err.message, stdout, stderr });
    });
    child.on('close', (exitCode) => {
      clearTimeout(timer);
      const manifestPath = path.join(buildDir, 'manifest.json');
      if (exitCode !== 0 || !fs.existsSync(manifestPath)) {
        resolve({
          ok: false,
          error: (stderr || stdout || `python3 exited with code ${exitCode}`).trim(),
          stdout,
          stderr,
        });
        return;
      }
      try {
        const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
        resolve({ ok: true, manifest, stdout, stderr });
      } catch (e) {
        resolve({ ok: false, error: `Invalid manifest.json: ${e.message}`, stdout, stderr });
      }
    });
  });
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readBody(req, limitBytes = 512 * 1024) {
  return new Promise((resolve, reject) => {
    let data = '';
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limitBytes) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      data += chunk.toString('utf8');
    });
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch (e) {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function listRecentBuilds() {
  if (!fs.existsSync(BUILDS_DIR)) return [];
  const entries = fs.readdirSync(BUILDS_DIR, { withFileTypes: true });
  const list = [];
  for (const ent of entries) {
    if (!ent.isDirectory() || ent.name.startsWith('_')) continue;
    const mPath = path.join(BUILDS_DIR, ent.name, 'manifest.json');
    const metaPath = path.join(BUILDS_DIR, ent.name, 'meta.json');
    if (!fs.existsSync(mPath)) continue;
    try {
      const manifest = JSON.parse(fs.readFileSync(mPath, 'utf8'));
      const meta = fs.existsSync(metaPath) ? JSON.parse(fs.readFileSync(metaPath, 'utf8')) : {};
      list.push({
        buildId: ent.name,
        title: manifest.title,
        partCount: manifest.part_count,
        totalTriangles: manifest.total_triangles,
        estGrams: manifest.est_grams,
        allWatertight: manifest.all_watertight,
        provider: meta.provider || 'local',
        model: meta.model || '',
        createdAt: meta.createdAt || fs.statSync(mPath).mtimeMs,
      });
    } catch {
      // skip corrupt folder
    }
  }
  return list.sort((a, b) => b.createdAt - a.createdAt).slice(0, 24);
}

async function handleChatSSE(req, res) {
  let body;
  try {
    body = await readBody(req);
  } catch (e) {
    sendJson(res, 400, { error: e.message });
    return;
  }

  const provider = body.provider === 'codex' ? 'codex' : 'agy';
  const model = typeof body.model === 'string' ? body.model.trim() : '';
  const userPrompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
  if (!userPrompt) {
    sendJson(res, 400, { error: 'Prompt is required' });
    return;
  }

  const providers = await discoverProviders();
  if (!providers[provider]?.available) {
    sendJson(res, 503, { error: `${provider} is not available on this machine (${providers[provider]?.authStatus || 'unavailable'})` });
    return;
  }

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
  });

  const emit = (event, data) => {
    if (!res.writableEnded) {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    }
  };

  const sessionId = body.sessionId || crypto.randomUUID();
  let session = sessions.get(sessionId);
  if (!session) {
    session = { id: sessionId, history: [], lastCode: null, lastManifest: null };
    // Allow seeding session context from an existing saved buildId
    if (body.buildId && /^[a-zA-Z0-9_-]+$/.test(body.buildId)) {
      const bDir = path.join(BUILDS_DIR, body.buildId);
      const codeP = path.join(bDir, 'generate.py');
      const manP = path.join(bDir, 'manifest.json');
      if (fs.existsSync(codeP)) session.lastCode = fs.readFileSync(codeP, 'utf8');
      if (fs.existsSync(manP)) session.lastManifest = JSON.parse(fs.readFileSync(manP, 'utf8'));
    }
    sessions.set(sessionId, session);
  }

  const runner = provider === 'codex' ? runCodexPrompt : runAgyPrompt;

  try {
    emit('status', {
      stage: 'thinking',
      message: provider === 'codex' ? 'Codex is designing your 3D model...' : 'Antigravity is designing your 3D model...',
    });

    const fullPrompt = buildFullPrompt(userPrompt, session);
    let { response } = await runner({
      prompt: fullPrompt,
      model,
      onDelta: (delta) => emit('delta', { text: delta }),
      onStatus: (stage, message) => emit('status', { stage, message }),
    });

    let code = extractPythonCode(response);
    if (!code) {
      emit('error', {
        message: 'The model replied without a Python cad_kit script. Try asking specifically for a 3D printable object.',
        reply: response,
      });
      res.end();
      return;
    }

    const slug = Date.now().toString(36) + '-' + crypto.randomBytes(3).toString('hex');
    const buildDir = path.join(BUILDS_DIR, slug);

    let safetyErr = validatePythonSafety(code);
    let execRes = safetyErr ? { ok: false, error: safetyErr } : null;

    if (!execRes) {
      emit('status', { stage: 'building', message: 'Compiling watertight STLs & checking manifold...' });
      execRes = await executeCadScript(code, buildDir);
    }

    // Automatic 1-shot repair if generated Python script failed
    if (!execRes.ok) {
      emit('status', { stage: 'retrying', message: 'Fixing CAD geometry script automatically...' });
      const repairPrompt =
        `Your previous cad_kit Python script failed to run:\n` +
        `ERROR:\n${execRes.error.slice(0, 1200)}\n\n` +
        `PREVIOUS CODE:\n\`\`\`python\n${code}\n\`\`\`\n\n` +
        `Fix the script and return a concise note + the complete corrected \`\`\`python block using cad_kit. Do not call any tools.`;
      const retry = await runner({
        prompt: repairPrompt,
        model,
        onStatus: (stage, message) => emit('status', { stage, message }),
      });
      const retryCode = extractPythonCode(retry.response);
      if (retryCode) {
        const retrySafety = validatePythonSafety(retryCode);
        if (!retrySafety) {
          code = retryCode;
          response = retry.response;
          emit('status', { stage: 'building', message: 'Re-compiling fixed watertight STLs...' });
          execRes = await executeCadScript(code, buildDir);
        } else {
          execRes = { ok: false, error: retrySafety };
        }
      }
    }

    if (!execRes.ok) {
      emit('error', {
        message: `CAD build failed: ${execRes.error.slice(0, 500)}`,
        code,
      });
      res.end();
      return;
    }

    const replySummary = stripCodeBlocks(response) || `Built ${execRes.manifest.title} (${execRes.manifest.part_count} parts).`;
    const meta = {
      buildId: slug,
      provider,
      model: model || providers[provider].defaultModel,
      prompt: userPrompt,
      reply: replySummary,
      createdAt: Date.now(),
    };
    fs.writeFileSync(path.join(buildDir, 'meta.json'), JSON.stringify(meta, null, 2), 'utf8');

    session.lastCode = code;
    session.lastManifest = execRes.manifest;
    session.history.push({ role: 'user', summary: userPrompt });
    session.history.push({ role: 'assistant', summary: `${execRes.manifest.title}: ${execRes.manifest.part_count} parts` });

    emit('result', {
      sessionId,
      buildId: slug,
      provider,
      model: meta.model,
      reply: replySummary,
      manifest: execRes.manifest,
      code,
      stlBaseUrl: `/builds/${slug}`,
    });
    res.end();
  } catch (err) {
    emit('error', { message: err.message || String(err) });
    res.end();
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${HOST}:${PORT}`);
  const pathname = decodeURIComponent(url.pathname);

  // API Routes
  if (pathname === '/api/providers' && req.method === 'GET') {
    const force = url.searchParams.get('refresh') === '1';
    const providers = await discoverProviders(force);
    sendJson(res, 200, { ok: true, providers });
    return;
  }

  if (pathname === '/api/builds' && req.method === 'GET') {
    sendJson(res, 200, { ok: true, builds: listRecentBuilds() });
    return;
  }

  if (pathname.startsWith('/api/builds/') && req.method === 'GET') {
    const id = pathname.slice('/api/builds/'.length);
    if (!/^[a-zA-Z0-9_-]+$/.test(id)) {
      sendJson(res, 400, { error: 'Invalid build id' });
      return;
    }
    const bDir = path.join(BUILDS_DIR, id);
    const mPath = path.join(bDir, 'manifest.json');
    if (!fs.existsSync(mPath)) {
      sendJson(res, 404, { error: 'Build not found' });
      return;
    }
    const manifest = JSON.parse(fs.readFileSync(mPath, 'utf8'));
    const codeP = path.join(bDir, 'generate.py');
    const metaP = path.join(bDir, 'meta.json');
    const meta = fs.existsSync(metaP) ? JSON.parse(fs.readFileSync(metaP, 'utf8')) : {};
    sendJson(res, 200, {
      ok: true,
      buildId: id,
      provider: meta.provider || '',
      model: meta.model || '',
      manifest,
      code: fs.existsSync(codeP) ? fs.readFileSync(codeP, 'utf8') : '',
      meta,
      stlBaseUrl: `/builds/${id}`,
    });
    return;
  }

  if (pathname === '/api/chat' && req.method === 'POST') {
    await handleChatSSE(req, res);
    return;
  }

  // Static files (index.html, docs/*, examples/*, builds/<id>/*.stl)
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405);
    res.end('Method Not Allowed');
    return;
  }

  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const resolved = path.resolve(ROOT, rel);
  if (!resolved.startsWith(ROOT + path.sep) && resolved !== path.join(ROOT, 'index.html')) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    res.writeHead(404);
    res.end('Not Found');
    return;
  }
  const ext = path.extname(resolved).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  fs.createReadStream(resolved).pipe(res);
});

server.listen(PORT, HOST, async () => {
  const providers = await discoverProviders();
  console.log(`\n  Open 3D Builds Studio + Local AI Bridge`);
  console.log(`  URL:   http://${HOST}:${PORT}/`);
  console.log(`  agy:   ${providers.agy.available ? 'READY' : 'OFFLINE'} (${providers.agy.authStatus})`);
  console.log(`  codex: ${providers.codex.available ? 'READY' : 'OFFLINE'} (${providers.codex.authStatus})\n`);
});
