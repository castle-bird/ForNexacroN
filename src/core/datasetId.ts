/** Dataset을 가리키는 값의 ID. `@dsList`처럼 적을 수도 있다 */
export const datasetId = (value: string | null | undefined): string => value?.replace(/^@/, '') ?? '';
