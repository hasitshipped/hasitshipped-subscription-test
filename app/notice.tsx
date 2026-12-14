/** Shows `?msg=` after an action redirects back. */
export async function Notice({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { msg } = await searchParams;
  return typeof msg === "string" ? <div className="notice">{msg}</div> : null;
}
