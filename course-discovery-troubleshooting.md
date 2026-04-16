# Course Discovery Troubleshooting Guide

## Current Status

### ✅ Implementation Complete
- Backend endpoint: `POST /api/course-discovery/search` 
- Frontend API call: `api.searchCourses()`
- UI Component: CourseDiscoveryPage.jsx

### ❌ Issue Identified
Frontend shows "course search failed" while backend may be finding courses.

## Common Issues & Solutions

### 1. Authentication Required
**Problem**: Course discovery requires user authentication
**Solution**: Ensure user is logged in before using course search
- Check browser console for 401 errors
- Verify user session is active
- Log in again if needed

### 2. AI Timeout Issues
**Problem**: AI processing takes longer than client timeout
**Solution**: Increased timeouts already applied:
- Client timeout: 180000ms (3 minutes)
- Backend course search: 120000ms (2 minutes)
- Backend skill analysis: 120000ms (2 minutes)

### 3. Server Communication
**Problem**: Backend or frontend servers not running
**Solution**: Verify both servers are running:
```bash
# Check backend
curl http://localhost:3006/api/health

# Check ports
ss -tulnp | grep -E ":(3006|5175)"
```

## Debugging Steps

### Check Browser Console
1. Open browser DevTools (F12)
2. Go to Console tab
3. Search for "Course search error"
4. Look for specific error messages:
   - `ECONNABORTED` → Timeout issue
   - `Network Error` → Server down
   - `401` → Authentication required
   - `500` → Server error

### Check Network Tab
1. Open Network tab in DevTools
2. Filter for "search" or "course"
3. Check the failed request:
   - Request URL: `/api/course-discovery/search`
   - Request Payload: `{ learningGoal, searchType }`
   - Response status code
   - Response body

### Check Backend Logs
```bash
# View latest backend logs
tail -50 /tmp/server-final.log

# Look for course-discovery entries
grep "course-discovery" /tmp/server-final.log
```

## Expected Flow

1. User enters learning goal → Frontend
2. Frontend sends POST to `/api/course-discovery/search`
3. Backend validates authentication
4. Backend fetches courses from HPC portal
5. AI analyzes and ranks courses
6. Returns: `{ courses, topics, totalAvailable }`
7. Frontend displays results

## Known Working Tests

When backend logs show:
```
[course-discovery] Searching courses for: "i want to learn linux bash"
[course-discovery] Fetched 374 courses from HPC portal
[course-discovery] Found X relevant courses
```

But frontend fails, it's likely:
1. Authentication issue (401 response)
2. Response parsing error
3. Client timeout

### Quick Test
```bash
# Test backend directly (if logged in)
curl -X POST http://localhost:3006/api/course-discovery/search \
  -H "Content-Type: application/json" \
  -d '{"learningGoal":"linux bash","searchType":"text"}' \
  --cookie-jar cookies.txt \
  --cookie cookies.txt
```

## Most Likely Causes

1. **Authentication**: User not logged in when course search is called
2. **Session Expiry**: User session expired during search
3. **Response Format**: Frontend expects different structure than backend provides
4. **Network**: Fire connection between frontend and backend

## Recommended Fixes

1. **Add Authentication Check** in CourseDiscoveryPage:
```javascript
if (!user) {
  alert('Please log in to search for courses');
  return <Navigate to="/login" />;
}
```

2. **Add Better Error Messages**:
```javascript
catch (err) {
  console.error('Full error:', err);
  let errorMsg = 'Course search failed';
  if (err.response?.status === 401) {
    errorMsg = 'Please log in to search for courses';
  } else if (err.code === 'ECONNABORTED') {
    errorMsg = 'Search timed out. Please try again.';
  }
  setErrors([errorMsg]);
}
```

3. **Verify Response Structure**:
```javascript
console.log('Response data:', data);
console.log('Courses found:', data.courses?.length);
```

## Contact Information

If issue persists after trying above solutions:
1. Collect browser console logs
2. Collect backend logs
3. Note exact search query used
4. Note browser and version