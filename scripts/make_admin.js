#!/usr/bin/env node
// Give (or take away) moderator rights: admins publish safety notes and can
// mark routes as verified.
//   node scripts/make_admin.js someone@example.com
//   node scripts/make_admin.js someone@example.com --remove
// Works on whichever store the server uses (MONGO_URI set -> Mongo, else ./data files).
const path = require('path')
require('dotenv').config({ path: path.join(__dirname, '..', '.env') })

const repo = process.env.MONGO_URI ? require('../repo') : require('../repo-file')

async function main() {
  const [email, flag] = process.argv.slice(2)
  if (!email) {
    console.error('usage: node scripts/make_admin.js <email> [--remove]')
    process.exit(1)
  }
  const [user] = await repo.getByValue(repo.collections.users, 'email', email)
  if (!user) {
    console.error(`no user with email ${email}`)
    process.exit(1)
  }
  user.role = flag === '--remove' ? 'user' : 'admin'
  await repo.updateItem(repo.collections.users, user)
  console.log(`${user.username} <${email}> is now ${user.role}`)
  process.exit(0)
}

main()
