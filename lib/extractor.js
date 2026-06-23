import { readFileSync, statSync } from 'fs';
import { extname, basename } from 'path';

const TEXT_EXTENSIONS = new Set(['.txt', '.md', '.html']);
const TEXT_MAX_SIZE = 10 * 1024 * 1024;

const EXT_TO_SOURCE_TYPE = {
  '.txt': 'text',
  '.md': 'markdown',
  '.html': 'html',
};

function fileExtension(filePath) {
  return extname(filePath).toLowerCase();
}

function checkFileSize(filePath, maxSize) {
  const { size } = statSync(filePath);
  if (size > maxSize) {
    const err = new Error(`文件大小超限: ${size} > ${maxSize}`);
    err.code = 'ERR_52';
    throw err;
  }
  return size;
}

function makeError(msg, code) {
  const err = new Error(msg);
  err.code = code;
  return err;
}

function readTextFile(filePath) {
  const ext = fileExtension(filePath);
  checkFileSize(filePath, TEXT_MAX_SIZE);
  const content = readFileSync(filePath, 'utf-8');
  return {
    content,
    sourceType: EXT_TO_SOURCE_TYPE[ext],
    fileName: basename(filePath),
  };
}

function validateExtension(ext) {
  if (!TEXT_EXTENSIONS.has(ext)) {
    throw makeError(`不支持的文件格式: ${ext}`, 'ERR_50');
  }
}

export const MAGIC_MAP = [
  { bytes: [0x89, 0x50, 0x4E, 0x47], ext: '.png' },
  { bytes: [0xFF, 0xD8, 0xFF], ext: '.jpg' },
  { bytes: [0xFF, 0xD8, 0xFF], ext: '.jpeg' },
];

export function checkMagic(buf, ext) {
  if (TEXT_EXTENSIONS.has(ext)) return;
  const matched = MAGIC_MAP.filter(m => m.ext === ext);
  if (matched.length === 0) return;
  if (buf.length < 4) {
    throw makeError('文件内容过短，无法识别', 'ERR_50');
  }
  const match = matched[0];
  const header = buf.slice(0, match.bytes.length);
  const ok = match.bytes.every((b, i) => header[i] === b);
  if (!ok) {
    throw makeError(`文件魔数与扩展名不匹配: ${ext}`, 'ERR_50');
  }
}

export async function extract(filePath) {
  const ext = fileExtension(filePath);
  validateExtension(ext);
  return readTextFile(filePath);
}
