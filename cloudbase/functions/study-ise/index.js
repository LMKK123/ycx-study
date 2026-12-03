const { createHandler } = require('./handler.cjs')

exports.main = createHandler({
  config: process.env,
  authenticate: async (user, token) => {
    const response = await fetch(`https://${process.env.CLOUDBASE_ENV_ID}.api.tcloudbasegateway.com/v1/rdb/rest/rpc/get_study_growth_since`, {
      method: 'POST', signal: AbortSignal.timeout(15000),
      headers: { Authorization: `Bearer ${process.env.PUBLISHABLE_KEY}`, 'Content-Type': 'application/json', 'X-Csrfcode': 'study-v1.' + token },
      body: JSON.stringify({ p_user: user, p_token: token, p_revision: null })
    })
    if (!response.ok) throw Object.assign(new Error('登录验证失败，请重新登录后重试'), { code: 'UNAUTHORIZED' })
    const receipt = await response.json()
    if (!receipt || !Number.isInteger(receipt.revision)) throw Object.assign(new Error('登录验证失败，请重新登录后重试'), { code: 'UNAUTHORIZED' })
  }
})
