import { dev } from '$app/environment';
import { env } from '$env/dynamic/public';

export const apiUrl = (env.PUBLIC_API_URL || (dev ? '/api' : 'http://localhost:8000')).replace(/\/$/, '');
