// Only use claims verified by Supabase Auth. Never trust a client-supplied timestamp.
export function hasFreshDeletionAuth(claims, userId, nowSeconds) {
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
 if(!claims||claims.sub!==userId||claims.role!=='authenticated'||claims.is_anonymous===true||!uuid.test(claims.session_id??'')||!Array.isArray(claims.amr))return false;
 return claims.amr.some(a=>a&&['password','otp','recovery'].includes(a.method)&&Number.isInteger(a.timestamp)&&a.timestamp<=nowSeconds+30&&nowSeconds-a.timestamp<=300);
}
