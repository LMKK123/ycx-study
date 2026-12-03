exports.main = async event => {
  const { createHandler } = await import('./handler.mjs')
  return createHandler({ config: process.env, authenticate: async (user, token) => {
    const response = await fetch(`https://${process.env.CLOUDBASE_ENV_ID}.api.tcloudbasegateway.com/v1/rdb/rest/rpc/get_study_growth_since`, {
      method: 'POST', signal: AbortSignal.timeout(10000),
      headers: { Authorization: `Bearer ${process.env.PUBLISHABLE_KEY}`, 'Content-Type': 'application/json', 'X-Csrfcode': 'study-v1.' + token },
      body: JSON.stringify({ p_user: user, p_token: token, p_revision: null })
    })
    if (!response.ok || !Number.isInteger((await response.json())?.revision)) throw new Error('登录验证失败，请重新登录后重试')
  } })(event)
}
