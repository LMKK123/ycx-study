import { createCloudbaseClient } from './cloudbaseClient.js'

const env = import.meta.env.VITE_CLOUDBASE_ENV_ID
const publishableKey = import.meta.env.VITE_CLOUDBASE_PUBLISHABLE_KEY
if (import.meta.env.VITE_DATA_BACKEND && import.meta.env.VITE_DATA_BACKEND !== 'cloudbase') {
  throw new Error('本项目仅支持 CloudBase，请移除旧的数据库配置')
}
if (!env || !publishableKey) {
  throw new Error('CloudBase 环境 ID 或 Publishable Key 尚未配置')
}

export const database = createCloudbaseClient({ env, publishableKey, region: import.meta.env.VITE_CLOUDBASE_REGION || 'ap-shanghai' })

export const MEDIA_BUCKET = 'study-private'
