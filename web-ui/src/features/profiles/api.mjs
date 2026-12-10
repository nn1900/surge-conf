export async function request(method, endpoint, data) {
  const headers = { 'x-surge-config': '1' }
  if (data !== undefined) headers['content-type'] = 'application/json'
  let response, result
  try {
    response = await fetch(endpoint, { method, headers, body: data === undefined ? undefined : JSON.stringify(data) })
    result = await response.json()
  } catch {
    throw new Error('Could not reach the local editor server. Check that it is running.')
  }
  if (!response.ok) throw new Error(result.error)
  return result
}
