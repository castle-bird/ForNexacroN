export interface EncodingInspection {
	encoding: 'utf8' | 'utf8bom' | 'euckr';
	declared?: string;
	unsupportedByDeploy: boolean;
}

/**
 * XML 파일의 바이트 헤더와 선언부(`encoding="..."`)를 검사한다.
 * `nexacrodeploy.exe`는 UTF-8(BOM 유/무)만 허용하고 EUC-KR은 거부한다.
 */
export function inspectXmlEncoding(bytes: Uint8Array): EncodingInspection {
	const hasBom = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
	const headAscii = Buffer.from(bytes.subarray(hasBom ? 3 : 0, Math.min(bytes.length, 256))).toString('latin1');
	const decl = headAscii.match(/<\?xml[^>]*encoding\s*=\s*["']([^"']+)["']/i)?.[1];
	const norm = decl?.toLowerCase();

	if (norm && /^(euc-kr|ks_c_5601|ms949|cp949)/.test(norm)) {
		return { encoding: 'euckr', declared: decl, unsupportedByDeploy: true };
	}
	if (hasBom) {
		return { encoding: 'utf8bom', declared: decl, unsupportedByDeploy: false };
	}
	try {
		new TextDecoder('utf-8', { fatal: true }).decode(bytes);
		return { encoding: 'utf8', declared: decl, unsupportedByDeploy: false };
	} catch {
		return { encoding: 'euckr', declared: decl, unsupportedByDeploy: true };
	}
}
