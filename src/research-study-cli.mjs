/** Offline planning/assertion analysis. Explicit regular-file input; stdout/stderr only. */
import {open} from 'node:fs/promises';
import {constants} from 'node:fs';
import {
  RESEARCH_LIMITS, ResearchStudyInputError, generateResearchStudy,
  validateResearchStudy, analyzeResearchStudy, generateResearchCandidateTrace
} from './research-study.mjs';

class ResearchCLIInputError extends TypeError {
  constructor(code, path, message) {super(message); this.code = code; this.path = path;}
}

const usage = `Notations-Elapsed-Gauge-Meter offline research (installed Node.js 22+):
  node src/research-study-cli.mjs generate [--seed UINT32] [--count 1..16]
  node src/research-study-cli.mjs validate <study.json>
  node src/research-study-cli.mjs analyze <study.json>
  node src/research-study-cli.mjs trace <study.json> --candidate ID
Proposals are not executable workloads. Supplied provenance is unverified.
Synthetic traces and logical ticks do not measure GPUs. No implicit output files.
`;

function options(args, allowed) {
  const result = {};
  for (let index = 0; index < args.length; index += 2) {
    const name = args[index];
    if (!Object.hasOwn(allowed, name) || Object.hasOwn(result, allowed[name]) || args[index + 1] === undefined) {
      throw new ResearchCLIInputError('INVALID_OPTIONS', '$.options', 'Unsupported, duplicate or incomplete option');
    }
    const key = allowed[name], value = args[index + 1];
    if (key === 'seed' || key === 'count') {
      if (!/^(0|[1-9][0-9]*)$/.test(value)) {
        throw new ResearchCLIInputError('INVALID_OPTIONS', `$.options.${key}`, 'Expected unsigned decimal integer');
      }
      result[key] = Number(value);
    } else result[key] = value;
  }
  return result;
}

async function readStudy(path) {
  if (typeof path !== 'string' || path.length === 0) {
    throw new ResearchCLIInputError('INPUT_FILE', '$.input', 'An explicit regular input file is required');
  }
  try {
    const file = await open(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
    try {
      const stat = await file.stat();
      if (!stat.isFile()) throw new ResearchCLIInputError('INPUT_FILE', '$.input', 'Input must be a regular file');
      if (stat.size > RESEARCH_LIMITS.maxInputBytes) {
        throw new ResearchCLIInputError('INPUT_LIMIT', '$', 'Input exceeds 65536 bytes');
      }
      const buffer = Buffer.alloc(RESEARCH_LIMITS.maxInputBytes + 1);
      let total = 0;
      while (total < buffer.length) {
        const {bytesRead} = await file.read(buffer, total, buffer.length - total, null);
        if (!bytesRead) break;
        total += bytesRead;
      }
      if (total > RESEARCH_LIMITS.maxInputBytes) {
        throw new ResearchCLIInputError('INPUT_LIMIT', '$', 'Input exceeds 65536 bytes');
      }
      // Preserve a BOM so the strict JSON parser refuses it; do not normalize source bytes.
      return new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(buffer.subarray(0, total));
    } finally {await file.close();}
  } catch (error) {
    if (error instanceof ResearchCLIInputError) throw error;
    if (error?.code === 'ERR_ENCODING_INVALID_ENCODED_DATA') {
      throw new ResearchCLIInputError('INVALID_UTF8', '$', 'Input must be valid UTF-8');
    }
    // This classification is confined to the file-read boundary, never analyzer errors.
    if ((Number.isInteger(error?.errno) && typeof error?.syscall === 'string') || error?.code === 'ERR_INVALID_ARG_VALUE') {
      throw new ResearchCLIInputError('INPUT_FILE', '$.input', 'Could not read the explicit input file');
    }
    throw error;
  }
}

try {
  const [command, ...args] = process.argv.slice(2);
  let output;
  if (command === '--help' && args.length === 0) output = usage;
  else if (command === 'generate') {
    output = generateResearchStudy(options(args, {'--seed': 'seed', '--count': 'count'})) + '\n';
  } else if (command === 'validate' && args.length === 1) {
    output = JSON.stringify(validateResearchStudy(await readStudy(args[0])), null, 2) + '\n';
  } else if (command === 'analyze' && args.length === 1) {
    output = JSON.stringify(analyzeResearchStudy(await readStudy(args[0])), null, 2) + '\n';
  } else if (command === 'trace' && args.length >= 1) {
    const parsed = options(args.slice(1), {'--candidate': 'candidateId'});
    if (!Object.hasOwn(parsed, 'candidateId')) throw new ResearchCLIInputError('INVALID_OPTIONS', '$.candidateId', 'An explicit candidate ID is required');
    output = generateResearchCandidateTrace(await readStudy(args[0]), parsed.candidateId) + '\n';
  } else throw new ResearchCLIInputError('INVALID_COMMAND', '$.command', 'Unsupported command or arguments; use --help');
  process.stdout.write(output);
} catch (error) {
  const expected = error instanceof ResearchCLIInputError || error instanceof ResearchStudyInputError;
  const clean = (value, bound) => String(value).slice(0, bound).replace(/[\u0000-\u001f\u007f]/g, ' ');
  process.stderr.write(expected
    ? `Research study refused [${clean(error.code, 64)}] ${clean(error.path, 256)}: ${clean(error.message, 512)}\n`
    : `Unexpected research study failure: ${clean(error?.name ?? 'NonErrorThrow', 128)}: ${clean(error?.message ?? error, 768)}\n`);
  process.exitCode = expected ? 1 : 2;
}
