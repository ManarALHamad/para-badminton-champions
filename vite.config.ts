import { defineConfig } from 'vite'
import { lanRooms } from './server/lan-rooms.mjs'

export default defineConfig({ devtools: false, plugins: [lanRooms()] })
