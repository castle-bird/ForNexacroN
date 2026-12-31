// 생성된 VSIX(ZIP) 내부 파일이 허용 목록 밖 자산을 포함하지 않는지 검증한다.
import assert from 'node:assert/strict';
import fs from 'node:fs';

const vsixPath = process.argv[2];
assert.ok(vsixPath, '사용법: node scripts/check-vsix.mjs <path-to.vsix>');

const entries = readZipEntries(fs.readFileSync(vsixPath));
assert.ok(entries.length > 0, 'VSIX 파일 목록이 비어 있습니다.');

const allowed = [
	/^\[Content_Types\]\.xml$/,
	/^extension\.vsixmanifest$/,
	/^extension\/package\.json$/,
	/^extension\/readme\.md$/i,
	/^extension\/changelog\.md$/i,
	/^extension\/LICENSE(?:\.txt)?$/i,
	/^extension\/dist\/.+$/,
	/^extension\/media\/.+$/,
];

const forbidden = [
	/\.geninfo$/i,
	/\.xtheme$/i,
	/\.info$/i,
	/\.map$/i,
	/nexacrolib/i,
	/(^|\/)(docs|src|scripts|tmp|samples|outputs|images)\//i,
	/(^|\/)(AGENTS|CLAUDE|GEMINI)\.md$/i,
];

const bad = entries.filter(name => !allowed.some(re => re.test(name)) || forbidden.some(re => re.test(name)));
assert.deepEqual(bad, [], `VSIX 허용 목록 위반 파일: ${bad.join(', ')}`);
assert.ok(entries.includes('extension/dist/extension.js'), 'extension/dist/extension.js 누락');
assert.ok(entries.includes('extension/dist/webview.js'), 'extension/dist/webview.js 누락');
for (const name of ['xcss', 'nexacro']) { assert.ok(entries.includes(`extension/media/syntaxes/${name}.tmLanguage.json`), `${name} 문법 파일 누락`); }
for (const icon of ['xfdl', 'xcss', 'xjs']) {
	for (const theme of ['light', 'dark']) { assert.ok(entries.includes(`extension/media/icons/${icon}-${theme}.svg`), `${icon} 아이콘 누락`); }
}
assert.ok(entries.includes('extension/media/logo.png'), '확장 아이콘 누락');
assert.ok(entries.includes('extension/dist/THIRD-PARTY-NOTICES.txt'), 'THIRD-PARTY-NOTICES.txt 누락');
console.log(`[check:vsix] OK (${entries.length} entries)`);

function readZipEntries(buf) {
	let eocd = -1;
	for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
		if (buf.readUInt32LE(i) === 0x06054b50) {
			eocd = i;
			break;
		}
	}
	assert.ok(eocd >= 0, '유효한 ZIP(VSIX) 헤더를 찾지 못했습니다.');
	const count = buf.readUInt16LE(eocd + 10);
	let offset = buf.readUInt32LE(eocd + 16);
	const names = [];
	for (let i = 0; i < count; i++) {
		assert.equal(buf.readUInt32LE(offset), 0x02014b50, '손상된 ZIP central directory');
		const nameLen = buf.readUInt16LE(offset + 28);
		const extraLen = buf.readUInt16LE(offset + 30);
		const commentLen = buf.readUInt16LE(offset + 32);
		names.push(buf.subarray(offset + 46, offset + 46 + nameLen).toString('utf8'));
		offset += 46 + nameLen + extraLen + commentLen;
	}
	return names;
}
