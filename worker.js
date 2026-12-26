// Cloudflare Worker entry for ssretailservices.in
// Static files (HTML, images) are served from the repo root by Workers Static Assets.
// This script only handles what is not a file: the Razorpay API routes and the /png redirect.
// Razorpay keys are Worker *secrets* (RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET) — never put them in this repo.
import * as createOrder from './functions/api/create-order.js';
import * as verifyPayment from './functions/api/verify-payment.js';
import * as waOnboard from './functions/api/wa-onboard.js';
import * as waClients from './functions/api/wa-clients.js';
import * as webhook from './functions/api/webhook.js';
import { leads as waLeads, config as waConfig, businesses as waBusinesses, orders as waOrders, invites as waInvites, purchases as waPurchases, coupons as waCoupons } from './functions/api/wa-admin.js';
import * as waHealth from './functions/api/wa-health.js';
import * as payDone from './functions/api/pay-done.js';
import * as waImg from './functions/api/wa-img.js';
import { order as buyOrder, verify as buyVerify, coupon as buyCoupon } from './functions/api/buy.js';

const routes = {
  '/api/create-order': createOrder,
  '/api/verify-payment': verifyPayment,
  '/api/wa-onboard': waOnboard,
  '/api/wa-clients': waClients,
  '/webhook': webhook,
  '/api/webhook': webhook,
  '/api/wa-leads': waLeads,
  '/api/wa-config': waConfig,
  '/api/wa-businesses': waBusinesses,
  '/api/wa-orders': waOrders,
  '/api/wa-invite': waInvites,
  '/api/wa-purchases': waPurchases,
  '/api/buy-order': buyOrder,
  '/api/buy-verify': buyVerify,
  '/api/buy-coupon': buyCoupon,
  '/api/wa-coupons': waCoupons,
  '/api/wa-health': waHealth,
  '/api/pay-done': payDone,
  '/api/wa-img': waImg
};

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';

    const route = routes[path];
    if (route) {
      return request.method === 'POST' && route.onRequestPost ? route.onRequestPost({ request, env, ctx }) : route.onRequest({ request, env, ctx });
    }

    // menu photos uploaded from /admin
    if (path.startsWith('/img/')) return waImg.serveImage(path.slice(5), env);

    // ssretailservices.in/png → PNG Connect web application
    if (path === '/png' || path.startsWith('/png/')) {
      return Response.redirect('https://png-connect-bokaro.netlify.app/', 302);
    }

    return env.ASSETS.fetch(request);
  }
};
