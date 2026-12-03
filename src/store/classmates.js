import { database } from '../lib/cloudbase'
import { getAdminUser, getCurrentUser, getGrowthToken } from '../lib/auth'

function identity() {
  const user = getAdminUser() || getCurrentUser()
  const token = getGrowthToken()
  if (!user || !token) throw new Error('请重新登录后再试')
  return { user, token }
}

async function call(name, args) {
  const { data, error } = await database.rpc(name, args)
  if (error) throw error
  return data
}

export async function getAvatar() {
  const { user, token } = identity()
  return call('get_study_avatar', { p_user: user, p_token: token, p_target: getAdminUser() && getCurrentUser() ? getCurrentUser() : null })
}

export async function setAvatar(avatar) {
  const { user, token } = identity()
  return call('set_study_avatar', { p_user: user, p_token: token, p_avatar: avatar, p_target: getAdminUser() && getCurrentUser() ? getCurrentUser() : null })
}

export async function getStudyRoom(day) {
  const { user, token } = identity()
  return call('get_study_room', { p_user: user, p_token: token, p_day: day, p_target: getAdminUser() ? getCurrentUser() : null })
}

export async function getCollectionRoom() {
  const { user, token } = identity()
  try {
    return await call('get_collection_room', { p_user: user, p_token: token, p_target: getAdminUser() ? getCurrentUser() : null })
  } catch (error) {
    if (error?.code === 'PGRST202' || /Could not find.*get_collection_room/i.test(error?.message || '')) {
      throw new Error('同桌收藏访问尚未开通，需要先启用数据库接口。你的收藏不受影响。', { cause: error })
    }
    throw error
  }
}

export async function postStudyMessage(body, teacher = false, password = null) {
  const { user, token } = identity()
  return call('post_study_message', { p_user: user, p_token: token, p_body: body, p_teacher: teacher, p_password: password, p_target: getAdminUser() ? getCurrentUser() : null })
}

export async function readStudyRoom(lastId) {
  const { user, token } = identity()
  return call('read_study_room', { p_user: user, p_token: token, p_last_id: lastId })
}
