const path = require('path');
const fs = require('fs');

process.env.NODE_ENV = 'test';

const { setDbFile, load, transaction } = require('../db/jsondb');

const TEST_DB = path.join(__dirname, 'test-data.json');

beforeEach(() => {
  setDbFile(TEST_DB);
  if (fs.existsSync(TEST_DB)) fs.unlinkSync(TEST_DB);
});

afterAll(() => {
  if (fs.existsSync(TEST_DB)) fs.unlinkSync(TEST_DB);
});

const { app, CALENDAR_COLORS } = require('../server');
const request = require('supertest');
const { addDays } = require('../db/rotation');

function createHousehold(agent) {
  return agent
    .post('/api/auth/register-household')
    .send({
      householdName: 'Test Home',
      members: [
        { name: 'Alice', username: 'alice', password: 'pass123' },
        { name: 'Bob', username: 'bob', password: 'pass456' }
      ]
    });
}

describe('API', () => {
  describe('Auth', () => {
    it('POST /api/auth/register-household should create household and users', async () => {
      const agent = request.agent(app);
      const res = await createHousehold(agent);
      expect(res.status).toBe(200);
      expect(res.body.household.name).toBe('Test Home');
      expect(res.body.user.name).toBe('Alice');
    });

    it('POST /api/auth/register-household should reject missing fields', async () => {
      const res = await request(app)
        .post('/api/auth/register-household')
        .send({ householdName: 'Bad' });
      expect(res.status).toBe(400);
      expect(res.body.error).toContain('Falta');
    });

    it('POST /api/auth/login should authenticate valid users', async () => {
      const agent = request.agent(app);
      await createHousehold(agent);
      const res = await agent
        .post('/api/auth/login')
        .send({ username: 'alice', password: 'pass123' });
      expect(res.status).toBe(200);
      expect(res.body.user.name).toBe('Alice');
    });

    it('POST /api/auth/login should reject wrong password', async () => {
      const agent = request.agent(app);
      await createHousehold(agent);
      const res = await agent
        .post('/api/auth/login')
        .send({ username: 'alice', password: 'wrong' });
      expect(res.status).toBe(401);
    });

    it('POST /api/auth/login should reject non-existent user', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ username: 'nonexistent', password: 'pass123' });
      expect(res.status).toBe(401);
    });

    it('POST /api/auth/logout should destroy session', async () => {
      const agent = request.agent(app);
      await createHousehold(agent);
      await agent.post('/api/auth/logout');
      const res = await agent.get('/api/me');
      expect(res.status).toBe(401);
    });
  });

  describe('Me (authenticated)', () => {
    function authedAgent() {
      const agent = request.agent(app);
      return createHousehold(agent).then(() => agent);
    }

    it('GET /api/me should return user profile', async () => {
      const agent = await authedAgent();
      const res = await agent.get('/api/me');
      expect(res.status).toBe(200);
      expect(res.body.user.name).toBe('Alice');
      expect(res.body.household.name).toBe('Test Home');
      expect(res.body.members).toHaveLength(2);
    });

    it('GET /api/me should return 401 when not authenticated', async () => {
      const res = await request(app).get('/api/me');
      expect(res.status).toBe(401);
    });

    it('POST /api/me/password should change password', async () => {
      const agent = await authedAgent();
      const res = await agent
        .post('/api/me/password')
        .send({ currentPassword: 'pass123', newPassword: 'newpass123' });
      expect(res.status).toBe(200);

      const loginRes = await request(app)
        .post('/api/auth/login')
        .send({ username: 'alice', password: 'newpass123' });
      expect(loginRes.status).toBe(200);
    });

    it('POST /api/me/password should reject wrong current password', async () => {
      const agent = await authedAgent();
      const res = await agent
        .post('/api/me/password')
        .send({ currentPassword: 'wrong', newPassword: 'newpass123' });
      expect(res.status).toBe(400);
    });

    it('POST /api/me/password should reject short passwords', async () => {
      const agent = await authedAgent();
      const res = await agent
        .post('/api/me/password')
        .send({ currentPassword: 'pass123', newPassword: 'ab' });
      expect(res.status).toBe(400);
    });

    it('PUT /api/me/recovery-email should save email', async () => {
      const agent = await authedAgent();
      const res = await agent
        .put('/api/me/recovery-email')
        .send({ email: 'alice@test.com' });
      expect(res.status).toBe(200);
      expect(res.body.user.recoveryEmail).toBe('alice@test.com');
    });

    it('PUT /api/me/avatar should save avatar data URL', async () => {
      const agent = await authedAgent();
      const res = await agent
        .put('/api/me/avatar')
        .send({ avatarDataUrl: 'data:image/png;base64,fake' });
      expect(res.status).toBe(200);
      expect(res.body.user.avatar).toBe('data:image/png;base64,fake');
    });

    it('PUT /api/me/avatar should reject large images', async () => {
      const agent = await authedAgent();
      const big = 'data:image/png;base64,' + 'a'.repeat(2_000_000);
      const res = await agent
        .put('/api/me/avatar')
        .send({ avatarDataUrl: big });
      expect(res.status).toBe(400);
    });
  });

  describe('Tasks (authenticated)', () => {
    function authedAgent() {
      const agent = request.agent(app);
      return createHousehold(agent).then(() => agent);
    }

    it('POST /api/tasks should create a task', async () => {
      const agent = await authedAgent();
      const res = await agent
        .post('/api/tasks')
        .send({ name: 'Clean kitchen', frequencyLabel: 'Semanal' });
      expect(res.status).toBe(200);
      expect(res.body.task.name).toBe('Clean kitchen');
    });

    it('POST /api/tasks should create a task with custom frequency', async () => {
      const agent = await authedAgent();
      const res = await agent
        .post('/api/tasks')
        .send({ name: 'Custom task', frequencyLabel: 'Personalizado', customDays: '10' });
      expect(res.status).toBe(200);
      expect(res.body.task.frequencyDays).toBe(10);
    });

    it('POST /api/tasks should reject invalid custom days', async () => {
      const agent = await authedAgent();
      const res = await agent
        .post('/api/tasks')
        .send({ name: 'Bad custom', frequencyLabel: 'Personalizado', customDays: '0' });
      expect(res.status).toBe(400);
    });

    it('POST /api/tasks should reject missing name', async () => {
      const agent = await authedAgent();
      const res = await agent
        .post('/api/tasks')
        .send({ frequencyLabel: 'Semanal' });
      expect(res.status).toBe(400);
    });

    it('POST /api/tasks should reject missing frequency', async () => {
      const agent = await authedAgent();
      const res = await agent
        .post('/api/tasks')
        .send({ name: 'Test' });
      expect(res.status).toBe(400);
    });

    it('GET /api/tasks should list tasks', async () => {
      const agent = await authedAgent();
      await agent.post('/api/tasks').send({ name: 'Task A', frequencyLabel: 'Semanal' });
      await agent.post('/api/tasks').send({ name: 'Task B', frequencyLabel: 'Quincenal' });
      const res = await agent.get('/api/tasks');
      expect(res.status).toBe(200);
      expect(res.body.tasks).toHaveLength(2);
      expect(res.body.frequencies).toBeDefined();
    });

    it('PUT /api/tasks/:id should update a task', async () => {
      const agent = await authedAgent();
      const created = await agent
        .post('/api/tasks')
        .send({ name: 'Old name', frequencyLabel: 'Semanal' });
      const taskId = created.body.task.id;

      const res = await agent
        .put('/api/tasks/' + taskId)
        .send({ name: 'New name', description: 'Updated desc' });
      expect(res.status).toBe(200);
      expect(res.body.task.name).toBe('New name');
      expect(res.body.task.description).toBe('Updated desc');
    });

    it('PUT /api/tasks/:id should return 404 for non-existent task', async () => {
      const agent = await authedAgent();
      const res = await agent
        .put('/api/tasks/nonexistent')
        .send({ name: 'Test' });
      expect(res.status).toBe(404);
    });

    it('POST /api/tasks/:id/toggle-active should toggle task active state', async () => {
      const agent = await authedAgent();
      const created = await agent
        .post('/api/tasks')
        .send({ name: 'Toggle me', frequencyLabel: 'Semanal' });
      const taskId = created.body.task.id;

      const res = await agent.post('/api/tasks/' + taskId + '/toggle-active');
      expect(res.status).toBe(200);
      expect(res.body.task.active).toBe(false);

      const res2 = await agent.post('/api/tasks/' + taskId + '/toggle-active');
      expect(res2.body.task.active).toBe(true);
    });

    it('DELETE /api/tasks/:id should delete a task', async () => {
      const agent = await authedAgent();
      const created = await agent
        .post('/api/tasks')
        .send({ name: 'Delete me', frequencyLabel: 'Semanal' });
      const taskId = created.body.task.id;

      const res = await agent.delete('/api/tasks/' + taskId);
      expect(res.status).toBe(200);

      const list = await agent.get('/api/tasks');
      expect(list.body.tasks).toHaveLength(0);
    });

    it('DELETE /api/tasks/:id should return 404 for non-existent task', async () => {
      const agent = await authedAgent();
      const res = await agent.delete('/api/tasks/nonexistent');
      expect(res.status).toBe(404);
    });
  });

  describe('Assignments (authenticated)', () => {
    function authedAgentWithTask() {
      const agent = request.agent(app);
      return createHousehold(agent)
        .then(() => agent.post('/api/tasks').send({ name: 'Vacuum', frequencyLabel: 'Semanal' }))
        .then(() => agent);
    }

    it('GET /api/assignments should generate and return current week', async () => {
      const agent = await authedAgentWithTask();
      const res = await agent.get('/api/assignments');
      expect(res.status).toBe(200);
      expect(res.body.weekStart).toBeDefined();
      expect(res.body.byUser).toBeDefined();
      expect(res.body.currentUserId).toBeDefined();
    });

    it('POST /api/assignments/generate should generate assignments', async () => {
      const agent = await authedAgentWithTask();
      const res = await agent.post('/api/assignments/generate');
      expect(res.status).toBe(200);
      expect(res.body.weekStart).toBeDefined();
    });

    it('GET /api/assignments should auto-generate when frontend requests a future week (timezone mismatch)', async () => {
      // Simula el caso donde el frontend (en Madrid, UTC+2) ya está en domingo
      // a las 08:00+ pero el servidor (configurado en ART, UTC-3) todavía está
      // en sábado por la noche. El frontend pide la semana NUEVA y el servidor
      // debe generarla aunque su currentWeekStart() devuelva la semana anterior.
      const agent = await authedAgentWithTask();

      // Calculamos el domingo que sigue al currentWeekStart() del servidor
      // para simular lo que mandaría un frontend en una zona horaria adelantada.
      const currentRes = await agent.get('/api/assignments');
      const currentWeek = currentRes.body.weekStart;
      const nextSunday = addDays(currentWeek, 7);

      // Pedir la semana "futura" (desde la perspectiva del servidor)
      const res = await agent.get('/api/assignments?weekStart=' + nextSunday);
      expect(res.status).toBe(200);
      expect(res.body.weekStart).toBe(nextSunday);

      // Debe haber tareas generadas, no lista vacía
      const allTasks = Object.values(res.body.byUser).flatMap(u => u.tasks);
      expect(allTasks.length).toBeGreaterThan(0);
      allTasks.forEach(t => {
        expect(t.weekStart).toBe(nextSunday);
        expect(t.status).toBe('pending');
      });
    });

    it('GET /api/assignments should NOT auto-generate for a past week', async () => {
      // Pedir una semana pasada no debe disparar generación.
      const agent = await authedAgentWithTask();
      const res = await agent.get('/api/assignments?weekStart=2020-01-05');
      expect(res.status).toBe(200);
      // No hay tareas para esa semana porque nunca se generó (y no se debe generar ahora)
      const allTasks = Object.values(res.body.byUser).flatMap(u => u.tasks);
      expect(allTasks.length).toBe(0);
    });
  });

  describe('Swaps (authenticated)', () => {
    function setupWithAssignments() {
      const agent = request.agent(app);
      return createHousehold(agent)
        .then(() => agent.post('/api/tasks').send({ name: 'Task A', frequencyLabel: 'Semanal' }))
        .then(() => agent.post('/api/tasks').send({ name: 'Task B', frequencyLabel: 'Semanal' }))
        .then(() => agent.post('/api/assignments/generate'))
        .then(() => agent);
    }

    it('POST /api/swaps should create swap request', async () => {
      const agent = await setupWithAssignments();
      const week = await agent.get('/api/assignments');
      const all = week.body.all;
      const myTask = all.find(a => a.assignedToUserId === week.body.currentUserId);
      const partnerTask = all.find(a => a.assignedToUserId !== week.body.currentUserId);

      const res = await agent
        .post('/api/swaps')
        .send({ fromAssignmentId: myTask.id, toAssignmentId: partnerTask.id, message: 'Please!' });
      expect(res.status).toBe(200);
      expect(res.body.swap.status).toBe('pending');
    });

    it('POST /api/swaps should reject non-existent target', async () => {
      const agent = await setupWithAssignments();
      const week = await agent.get('/api/assignments');
      const all = week.body.all;
      const myTask = all.find(a => a.assignedToUserId === week.body.currentUserId);

      const res = await agent
        .post('/api/swaps')
        .send({ fromAssignmentId: myTask.id, toAssignmentId: 'nonexistent' });
      expect(res.status).toBe(404);
    });

    it('POST /api/swaps should reject missing assignment IDs', async () => {
      const agent = request.agent(app);
      await createHousehold(agent);
      const res = await agent.post('/api/swaps').send({ fromAssignmentId: 'a', message: 'hi' });
      expect(res.status).toBe(400);
    });

    it('GET /api/swaps should list swap requests', async () => {
      const agent = await setupWithAssignments();
      const res = await agent.get('/api/swaps');
      expect(res.status).toBe(200);
      expect(res.body.swaps).toBeDefined();
    });
  });

  describe('Week proposals (authenticated)', () => {
    // Crea el hogar con Alice/Bob, una tarea y la semana generada. Devuelve
    // un agente autenticado como Alice.
    function aliceAgentWithWeek() {
      const agent = request.agent(app);
      return createHousehold(agent)
        .then(() => agent.post('/api/tasks').send({ name: 'Vacuum', frequencyLabel: 'Semanal' }))
        .then(() => agent.post('/api/assignments/generate'))
        .then(() => agent);
    }

    // En loguea como Bob dentro del mismo hogar (mismo TEST_DB).
    async function bobAgent() {
      const agent = request.agent(app);
      await agent.post('/api/auth/login').send({ username: 'bob', password: 'pass456' });
      return agent;
    }

    function weekOf(agent) {
      return agent.get('/api/assignments').then(r => r.body);
    }

    it('POST /api/week-proposals should create a proposal and notify the partner', async () => {
      const alice = await aliceAgentWithWeek();
      const week = await weekOf(alice);
      // Tomamos una tarea pendiente asignada a Alice y la reasignamos a Bob.
      const assignment = week.all.find(a => a.status === 'pending');
      const bobId = Object.keys(week.byUser).find(id => id !== week.currentUserId);

      const res = await alice
        .post('/api/week-proposals')
        .send({ weekStart: week.weekStart, changes: [{ assignmentId: assignment.id, toUserId: bobId }] });
      expect(res.status).toBe(200);
      expect(res.body.proposal.status).toBe('pending');
      expect(res.body.proposal.changes).toHaveLength(1);
      expect(res.body.proposal.changes[0].toUserId).toBe(bobId);

      // Bob recibe una notificación de tipo week_proposal.
      const bob = await bobAgent();
      const notifs = await bob.get('/api/notifications');
      const wp = notifs.body.notifications.find(n => n.type === 'week_proposal');
      expect(wp).toBeDefined();
      expect(wp.weekProposalId).toBe(res.body.proposal.id);
    });

    it('POST /api/week-proposals should reject a non-existent assignment', async () => {
      const alice = await aliceAgentWithWeek();
      const week = await weekOf(alice);
      const bobId = Object.keys(week.byUser).find(id => id !== week.currentUserId);
      const res = await alice
        .post('/api/week-proposals')
        .send({ weekStart: week.weekStart, changes: [{ assignmentId: 'nope', toUserId: bobId }] });
      expect(res.status).toBe(400);
    });

    it('POST /api/week-proposals should reject a toUser that is not a member', async () => {
      const alice = await aliceAgentWithWeek();
      const week = await weekOf(alice);
      const assignment = week.all.find(a => a.status === 'pending');
      const res = await alice
        .post('/api/week-proposals')
        .send({ weekStart: week.weekStart, changes: [{ assignmentId: assignment.id, toUserId: 'stranger' }] });
      expect(res.status).toBe(400);
    });

    it('POST /api/week-proposals should reject a completed assignment', async () => {
      const alice = await aliceAgentWithWeek();
      const week = await weekOf(alice);
      const bobId = Object.keys(week.byUser).find(id => id !== week.currentUserId);
      const assignment = week.all.find(a => a.status === 'pending');
      await alice.post(`/api/assignments/${assignment.id}/complete`);

      const res = await alice
        .post('/api/week-proposals')
        .send({ weekStart: week.weekStart, changes: [{ assignmentId: assignment.id, toUserId: bobId }] });
      expect(res.status).toBe(400);
      expect(res.body.error).toContain('completada');
    });

    it('POST /api/week-proposals should reject a second pending proposal for the same week', async () => {
      const alice = await aliceAgentWithWeek();
      const week = await weekOf(alice);
      const assignment = week.all.find(a => a.status === 'pending');
      const bobId = Object.keys(week.byUser).find(id => id !== week.currentUserId);
      await alice
        .post('/api/week-proposals')
        .send({ weekStart: week.weekStart, changes: [{ assignmentId: assignment.id, toUserId: bobId }] });

      const res = await alice
        .post('/api/week-proposals')
        .send({ weekStart: week.weekStart, changes: [{ assignmentId: assignment.id, toUserId: bobId }] });
      expect(res.status).toBe(400);
      expect(res.body.error).toContain('pendiente');
    });

    it('POST /api/week-proposals/:id/respond should apply only when all accept', async () => {
      const alice = await aliceAgentWithWeek();
      const week = await weekOf(alice);
      const assignment = week.all.find(a => a.status === 'pending');
      const bobId = Object.keys(week.byUser).find(id => id !== week.currentUserId);

      const created = await alice
        .post('/api/week-proposals')
        .send({ weekStart: week.weekStart, changes: [{ assignmentId: assignment.id, toUserId: bobId }] });
      const proposalId = created.body.proposal.id;

      // Bob acepta: todavía falta que el hogar complete (Alice no puede
      // responder a su propia propuesta, y es el único otro miembro).
      const bob = await bobAgent();
      const resp = await bob.post(`/api/week-proposals/${proposalId}/respond`).send({ decision: 'accept' });
      expect(resp.status).toBe(200);

      // Con 2 miembros, Bob es el único que responde (Alice propuso), así que
      // el consenso se completa y se aplica.
      expect(resp.body.proposal.status).toBe('accepted');

      // La asignación ahora está a nombre de Bob.
      const updated = await alice.get('/api/assignments?weekStart=' + week.weekStart);
      const updatedAssignment = updated.body.all.find(a => a.id === assignment.id);
      expect(updatedAssignment.assignedToUserId).toBe(bobId);
    });

    it('POST /api/week-proposals/:id/respond with deny discards and leaves week unchanged', async () => {
      const alice = await aliceAgentWithWeek();
      const week = await weekOf(alice);
      const assignment = week.all.find(a => a.status === 'pending');
      const bobId = Object.keys(week.byUser).find(id => id !== week.currentUserId);

      const created = await alice
        .post('/api/week-proposals')
        .send({ weekStart: week.weekStart, changes: [{ assignmentId: assignment.id, toUserId: bobId }] });

      const bob = await bobAgent();
      const resp = await bob.post(`/api/week-proposals/${created.body.proposal.id}/respond`).send({ decision: 'deny' });
      expect(resp.status).toBe(200);
      expect(resp.body.proposal.status).toBe('denied');

      // La asignación queda como estaba (seguía a nombre de quien la tenía).
      const updated = await alice.get('/api/assignments?weekStart=' + week.weekStart);
      const updatedAssignment = updated.body.all.find(a => a.id === assignment.id);
      expect(updatedAssignment.assignedToUserId).toBe(assignment.assignedToUserId);
    });

    it('POST /api/week-proposals/:id/respond should reject own proposal', async () => {
      const alice = await aliceAgentWithWeek();
      const week = await weekOf(alice);
      const assignment = week.all.find(a => a.status === 'pending');
      const bobId = Object.keys(week.byUser).find(id => id !== week.currentUserId);

      const created = await alice
        .post('/api/week-proposals')
        .send({ weekStart: week.weekStart, changes: [{ assignmentId: assignment.id, toUserId: bobId }] });

      const res = await alice.post(`/api/week-proposals/${created.body.proposal.id}/respond`).send({ decision: 'accept' });
      expect(res.status).toBe(403);
    });

    it('POST /api/week-proposals/:id/respond should reject double response', async () => {
      const alice = await aliceAgentWithWeek();
      const week = await weekOf(alice);
      const assignment = week.all.find(a => a.status === 'pending');
      const bobId = Object.keys(week.byUser).find(id => id !== week.currentUserId);

      const created = await alice
        .post('/api/week-proposals')
        .send({ weekStart: week.weekStart, changes: [{ assignmentId: assignment.id, toUserId: bobId }] });

      const bob = await bobAgent();
      await bob.post(`/api/week-proposals/${created.body.proposal.id}/respond`).send({ decision: 'accept' });
      // La propuesta ya se cerró (consenso completo), responder de nuevo falla.
      const res = await bob.post(`/api/week-proposals/${created.body.proposal.id}/respond`).send({ decision: 'deny' });
      expect(res.status).toBe(400);
    });

    it('POST /api/week-proposals/:id/respond should notify the result to everyone', async () => {
      const alice = await aliceAgentWithWeek();
      const week = await weekOf(alice);
      const assignment = week.all.find(a => a.status === 'pending');
      const bobId = Object.keys(week.byUser).find(id => id !== week.currentUserId);

      const created = await alice
        .post('/api/week-proposals')
        .send({ weekStart: week.weekStart, changes: [{ assignmentId: assignment.id, toUserId: bobId }] });

      const bob = await bobAgent();
      await bob.post(`/api/week-proposals/${created.body.proposal.id}/respond`).send({ decision: 'accept' });

      // Bob (que respondió) y Alice (que propuso) reciben la notificación de resultado.
      const bobNotifs = await bob.get('/api/notifications');
      expect(bobNotifs.body.notifications.some(n => n.type === 'week_proposal_result')).toBe(true);

      const aliceNotifs = await alice.get('/api/notifications');
      expect(aliceNotifs.body.notifications.some(n => n.type === 'week_proposal_result')).toBe(true);
    });

    it('GET /api/week-proposals should list proposals', async () => {
      const alice = await aliceAgentWithWeek();
      const week = await weekOf(alice);
      const assignment = week.all.find(a => a.status === 'pending');
      const bobId = Object.keys(week.byUser).find(id => id !== week.currentUserId);
      await alice
        .post('/api/week-proposals')
        .send({ weekStart: week.weekStart, changes: [{ assignmentId: assignment.id, toUserId: bobId }] });

      const res = await alice.get('/api/week-proposals');
      expect(res.status).toBe(200);
      expect(res.body.proposals).toHaveLength(1);
    });

    it('GET /api/week-proposals exposes myDecision per viewer', async () => {
      const alice = await aliceAgentWithWeek();
      const week = await weekOf(alice);
      const assignment = week.all.find(a => a.status === 'pending');
      const bobId = Object.keys(week.byUser).find(id => id !== week.currentUserId);
      const created = await alice
        .post('/api/week-proposals')
        .send({ weekStart: week.weekStart, changes: [{ assignmentId: assignment.id, toUserId: bobId }] });
      const proposalId = created.body.proposal.id;

      // El proponente (alice) ve la propuesta como propia: myDecision null y proposedByUserId = sí misma.
      const asAlice = await alice.get('/api/week-proposals');
      const aliceView = asAlice.body.proposals.find(p => p.id === proposalId);
      expect(aliceView.myDecision).toBeNull();
      expect(aliceView.proposedByUserId).toBe(week.currentUserId);

      // El votante (bob) ve myDecision null antes de responder.
      const bobAgent = request.agent(app);
      const bobLogin = await bobAgent
        .post('/api/auth/login')
        .send({ username: 'bob', password: 'pass456' });
      expect(bobLogin.status).toBe(200);
      const asBob = await bobAgent.get('/api/week-proposals');
      const bobView = asBob.body.proposals.find(p => p.id === proposalId);
      expect(bobView.myDecision).toBeNull();
      // El proponente sigue siendo alice (week.currentUserId), no bob.
      expect(bobView.proposedByUserId).toBe(week.currentUserId);
      expect(bobView.proposedByUserId).not.toBe(bobId);

      // Tras aceptar, myDecision refleja el voto de bob.
      await bobAgent
        .post(`/api/week-proposals/${proposalId}/respond`)
        .send({ decision: 'accept' });
      const after = await bobAgent.get('/api/week-proposals');
      const bobAfter = after.body.proposals.find(p => p.id === proposalId);
      expect(bobAfter.myDecision).toBe('accept');
      expect(bobAfter.status).toBe('accepted');
    });
  });

  describe('Notifications (authenticated)', () => {
    function authedAgent() {
      const agent = request.agent(app);
      return createHousehold(agent).then(() => agent);
    }

    it('GET /api/notifications should return notifications list', async () => {
      const agent = await authedAgent();
      const res = await agent.get('/api/notifications');
      expect(res.status).toBe(200);
      expect(res.body.notifications).toBeDefined();
    });
  });

  describe('Weeks / History (authenticated)', () => {
    function authedAgent() {
      const agent = request.agent(app);
      return createHousehold(agent).then(() => agent);
    }

    it('GET /api/weeks should return week list', async () => {
      const agent = await authedAgent();
      const res = await agent.get('/api/weeks');
      expect(res.status).toBe(200);
      expect(res.body.weeks).toBeDefined();
    });

    it('GET /api/history should return 400 without weekStart', async () => {
      const agent = await authedAgent();
      const res = await agent.get('/api/history');
      expect(res.status).toBe(400);
    });
  });

  describe('Stats (authenticated)', () => {
    function authedAgent() {
      const agent = request.agent(app);
      return createHousehold(agent).then(() => agent);
    }

    it('GET /api/stats should return stats', async () => {
      const agent = await authedAgent();
      const res = await agent.get('/api/stats');
      expect(res.status).toBe(200);
      expect(res.body.finishedWeeksCount).toBe(0);
    });
  });

  describe('Forgot/Reset password', () => {
    function authedAgent() {
      const agent = request.agent(app);
      return createHousehold(agent).then(() => agent);
    }

    it('POST /api/auth/forgot-password should return ok for existing user with email', async () => {
      const agent = await authedAgent();
      await agent.put('/api/me/recovery-email').send({ email: 'alice@test.com' });
      const res = await request(app)
        .post('/api/auth/forgot-password')
        .send({ username: 'alice' });
      expect(res.status).toBe(200);
      expect(res.body.hasEmail).toBe(true);
    });

    it('POST /api/auth/forgot-password should return hasEmail=false for user without recovery email', async () => {
      const agent = await authedAgent();
      const res = await request(app)
        .post('/api/auth/forgot-password')
        .send({ username: 'alice' });
      expect(res.status).toBe(200);
      expect(res.body.hasEmail).toBe(false);
    });

    it('POST /api/auth/reset-password should reset password with valid token', async () => {
      const agent = await authedAgent();
      await agent.put('/api/me/recovery-email').send({ email: 'alice@test.com' });
      await request(app)
        .post('/api/auth/forgot-password')
        .send({ username: 'alice' });

      const { load } = require('../db/jsondb');
      const data = load();
      const reset = data.passwordResets[0];

      const res = await request(app)
        .post('/api/auth/reset-password')
        .send({ token: reset.token, newPassword: 'newpass456' });
      expect(res.status).toBe(200);

      const loginRes = await request(app)
        .post('/api/auth/login')
        .send({ username: 'alice', password: 'newpass456' });
      expect(loginRes.status).toBe(200);
    });

    it('POST /api/auth/reset-password should reject expired tokens', async () => {
      const res = await request(app)
        .post('/api/auth/reset-password')
        .send({ token: 'invalid-token', newPassword: 'newpass456' });
      expect(res.status).toBe(400);
    });

    it('POST /api/auth/reset-password should reject short passwords', async () => {
      const res = await request(app)
        .post('/api/auth/reset-password')
        .send({ token: 'some-token', newPassword: 'ab' });
      expect(res.status).toBe(400);
    });
  });

  describe('Set last completed (manual history)', () => {
    function authedAgentWithTask() {
      const agent = request.agent(app);
      return createHousehold(agent)
        .then(() => agent.post('/api/tasks').send({ name: 'Manual Task', frequencyLabel: 'Semanal' }))
        .then(() => agent);
    }

    it('POST /api/tasks/:id/set-last-completed should register manual completion', async () => {
      const agent = await authedAgentWithTask();
      const tasks = await agent.get('/api/tasks');
      const taskId = tasks.body.tasks[0].id;
      const me = await agent.get('/api/me');

      const res = await agent
        .post('/api/tasks/' + taskId + '/set-last-completed')
        .send({ userId: me.body.user.id, date: '2024-01-01' });
      expect(res.status).toBe(200);
      expect(res.body.assignment.manualEntry).toBe(true);
    });

    it('POST /api/tasks/:id/set-last-completed should reject without userId or date', async () => {
      const agent = await authedAgentWithTask();
      const tasks = await agent.get('/api/tasks');
      const taskId = tasks.body.tasks[0].id;

      const res = await agent
        .post('/api/tasks/' + taskId + '/set-last-completed')
        .send({ userId: 'u1' });
      expect(res.status).toBe(400);
    });
  });

  describe('Pin task to user (authenticated)', () => {
    function setupWithTask() {
      const agent = request.agent(app);
      return createHousehold(agent)
        .then(() => agent.post('/api/tasks').send({ name: 'Pinned Task', frequencyLabel: 'Semanal' }))
        .then(() => agent);
    }

    async function memberIds(agent) {
      const me = await agent.get('/api/me');
      const other = me.body.members.find(m => m.id !== me.body.user.id);
      return { currentUserId: me.body.user.id, otherId: other.id };
    }

    it('PUT /api/tasks/:id/pin should set pin fields and move the current-week assignment to the pinned user', async () => {
      const agent = await setupWithTask();
      const taskId = (await agent.get('/api/tasks')).body.tasks[0].id;
      const weekRes = await agent.get('/api/assignments');
      const currentWeek = weekRes.body.weekStart;
      const { otherId } = await memberIds(agent);

      // Before the pin the task is with the low-load current user (not the pinned one).
      const beforeRow = weekRes.body.all.find(a => a.taskId === taskId);
      expect(beforeRow.assignedToUserId).not.toBe(otherId);

      const res = await agent
        .put('/api/tasks/' + taskId + '/pin')
        .send({ pinnedToUserId: otherId, pinnedFromWeek: currentWeek, pinnedToWeek: currentWeek });
      expect(res.status).toBe(200);
      expect(res.body.task.pinnedToUserId).toBe(otherId);
      expect(res.body.task.pinnedFromWeek).toBe(currentWeek);
      expect(res.body.task.pinnedToWeek).toBe(currentWeek);

      const after = await agent.get('/api/assignments');
      const afterRow = after.body.all.find(a => a.taskId === taskId);
      expect(afterRow.assignedToUserId).toBe(otherId);
    });

    it('PUT /api/tasks/:id/pin should clear pin fields without regenerating the current week', async () => {
      const agent = await setupWithTask();
      const taskId = (await agent.get('/api/tasks')).body.tasks[0].id;
      const weekRes = await agent.get('/api/assignments');
      const currentWeek = weekRes.body.weekStart;
      const { otherId } = await memberIds(agent);

      const pin = await agent
        .put('/api/tasks/' + taskId + '/pin')
        .send({ pinnedToUserId: otherId, pinnedFromWeek: currentWeek, pinnedToWeek: currentWeek });
      expect(pin.status).toBe(200);
      const pinnedRowId = (await agent.get('/api/assignments')).body.all.find(a => a.taskId === taskId).id;

      const res = await agent
        .put('/api/tasks/' + taskId + '/pin')
        .send({ pinnedToUserId: null });
      expect(res.status).toBe(200);
      expect(res.body.task.pinnedToUserId).toBeNull();
      expect(res.body.task.pinnedFromWeek).toBeNull();
      expect(res.body.task.pinnedToWeek).toBeNull();

      // No regeneration: same row, still with the pinned user, no duplicates.
      const after = await agent.get('/api/assignments');
      const rows = after.body.all.filter(a => a.taskId === taskId && a.weekStart === after.body.weekStart);
      expect(rows).toHaveLength(1);
      expect(rows[0].id).toBe(pinnedRowId);
      expect(rows[0].assignedToUserId).toBe(otherId);
    });

    it('PUT /api/tasks/:id/pin should be idempotent when set twice', async () => {
      const agent = await setupWithTask();
      const taskId = (await agent.get('/api/tasks')).body.tasks[0].id;
      const weekRes = await agent.get('/api/assignments');
      const currentWeek = weekRes.body.weekStart;
      const { otherId } = await memberIds(agent);

      const body = { pinnedToUserId: otherId, pinnedFromWeek: currentWeek, pinnedToWeek: currentWeek };
      const first = await agent.put('/api/tasks/' + taskId + '/pin').send(body);
      expect(first.status).toBe(200);
      const second = await agent.put('/api/tasks/' + taskId + '/pin').send(body);
      expect(second.status).toBe(200);

      const after = await agent.get('/api/assignments');
      const rows = after.body.all.filter(a => a.taskId === taskId && a.weekStart === after.body.weekStart);
      expect(rows).toHaveLength(1);
      expect(rows[0].assignedToUserId).toBe(otherId);
    });

    it('PUT /api/tasks/:id/pin should return 400 when fromWeek is in the past', async () => {
      const agent = await setupWithTask();
      const taskId = (await agent.get('/api/tasks')).body.tasks[0].id;
      const weekRes = await agent.get('/api/assignments');
      const currentWeek = weekRes.body.weekStart;
      const { otherId } = await memberIds(agent);

      const res = await agent
        .put('/api/tasks/' + taskId + '/pin')
        .send({ pinnedToUserId: otherId, pinnedFromWeek: addDays(currentWeek, -7), pinnedToWeek: currentWeek });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('La semana de inicio no puede ser anterior a la actual.');

      // No pin fields written on rejection.
      const tasks = await agent.get('/api/tasks');
      expect(tasks.body.tasks[0].pinnedToUserId).toBeUndefined();
    });

    it('PUT /api/tasks/:id/pin should return 400 when toWeek is before fromWeek', async () => {
      const agent = await setupWithTask();
      const taskId = (await agent.get('/api/tasks')).body.tasks[0].id;
      const weekRes = await agent.get('/api/assignments');
      const currentWeek = weekRes.body.weekStart;
      const { otherId } = await memberIds(agent);

      const res = await agent
        .put('/api/tasks/' + taskId + '/pin')
        .send({ pinnedToUserId: otherId, pinnedFromWeek: currentWeek, pinnedToWeek: addDays(currentWeek, -7) });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('La semana final no puede ser anterior a la inicial.');
    });

    it('PUT /api/tasks/:id/pin should return 400 when the user is not a household member', async () => {
      const agent = await setupWithTask();
      const taskId = (await agent.get('/api/tasks')).body.tasks[0].id;
      const weekRes = await agent.get('/api/assignments');
      const currentWeek = weekRes.body.weekStart;

      const res = await agent
        .put('/api/tasks/' + taskId + '/pin')
        .send({ pinnedToUserId: 'not-a-member', pinnedFromWeek: currentWeek, pinnedToWeek: currentWeek });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('La persona tiene que ser parte del hogar.');
    });

    it('PUT /api/tasks/:id/pin should return 400 when week fields are missing', async () => {
      const agent = await setupWithTask();
      const taskId = (await agent.get('/api/tasks')).body.tasks[0].id;
      const { otherId } = await memberIds(agent);

      const res = await agent
        .put('/api/tasks/' + taskId + '/pin')
        .send({ pinnedToUserId: otherId });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Fechas inválidas.');
    });

    it('PUT /api/tasks/:id/pin should return 400 for malformed week format', async () => {
      const agent = await setupWithTask();
      const taskId = (await agent.get('/api/tasks')).body.tasks[0].id;
      const weekRes = await agent.get('/api/assignments');
      const { otherId } = await memberIds(agent);

      const res = await agent
        .put('/api/tasks/' + taskId + '/pin')
        .send({ pinnedToUserId: otherId, pinnedFromWeek: 'not-a-date', pinnedToWeek: weekRes.body.weekStart });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Fechas inválidas.');
    });

    it('PUT /api/tasks/:id/pin should return 404 for a missing task', async () => {
      const agent = await setupWithTask();
      const weekRes = await agent.get('/api/assignments');
      const { otherId } = await memberIds(agent);

      const res = await agent
        .put('/api/tasks/nonexistent/pin')
        .send({ pinnedToUserId: otherId, pinnedFromWeek: weekRes.body.weekStart, pinnedToWeek: weekRes.body.weekStart });
      expect(res.status).toBe(404);
      expect(res.body.error).toBe('Tarea no encontrada.');
    });

    it('PUT /api/tasks/:id/pin should return 404 for a task from another household', async () => {
      const agent1 = request.agent(app);
      await createHousehold(agent1);
      const created = await agent1.post('/api/tasks').send({ name: 'Private Task', frequencyLabel: 'Semanal' });
      const taskId = created.body.task.id;
      const week1 = await agent1.get('/api/assignments');
      const me1 = await agent1.get('/api/me');
      const otherId1 = me1.body.members.find(m => m.id !== me1.body.user.id).id;

      const agent2 = request.agent(app);
      await agent2
        .post('/api/auth/register-household')
        .send({
          householdName: 'Other Home',
          members: [
            { name: 'Charlie', username: 'charlie', password: 'pass' },
            { name: 'Diana', username: 'diana', password: 'pass' }
          ]
        });

      const res = await agent2
        .put('/api/tasks/' + taskId + '/pin')
        .send({ pinnedToUserId: otherId1, pinnedFromWeek: week1.body.weekStart, pinnedToWeek: week1.body.weekStart });
      expect(res.status).toBe(404);
      expect(res.body.error).toBe('Tarea no encontrada.');
    });

    it('PUT /api/tasks/:id/pin should reassign an overdue carried assignment to the pinned user', async () => {
      const agent = request.agent(app);
      await createHousehold(agent);
      // No tasks yet: learn the server week without generating any assignment rows.
      const weekRes = await agent.get('/api/assignments');
      const currentWeek = weekRes.body.weekStart;
      const { otherId } = await memberIds(agent);

      const created = await agent.post('/api/tasks').send({ name: 'Carry Task', frequencyLabel: 'Semanal' });
      const taskId = created.body.task.id;

      // Overdue pending row in the past week, left uncompleted.
      const pastWeek = addDays(currentWeek, -7);
      await agent.post('/api/assignments/generate').send({ weekStart: pastWeek });
      const histBefore = await agent.get('/api/history?weekStart=' + pastWeek);
      const pastRow = Object.values(histBefore.body.byUser).flatMap(u => u.tasks).find(a => a.taskId === taskId);
      expect(pastRow.status).toBe('pending');
      expect(pastRow.assignedToUserId).not.toBe(otherId);

      const pinRes = await agent
        .put('/api/tasks/' + taskId + '/pin')
        .send({ pinnedToUserId: otherId, pinnedFromWeek: currentWeek, pinnedToWeek: currentWeek });
      expect(pinRes.status).toBe(200);

      // Current week: pin wins over carry-over -> assigned to the pinned user.
      const cur = await agent.get('/api/assignments');
      const curRow = cur.body.all.find(a => a.taskId === taskId);
      expect(curRow.assignedToUserId).toBe(otherId);

      // Past week: original row is preserved as carried.
      const histAfter = await agent.get('/api/history?weekStart=' + pastWeek);
      const pastRowAfter = Object.values(histAfter.body.byUser).flatMap(u => u.tasks).find(a => a.taskId === taskId);
      expect(pastRowAfter.status).toBe('carried');
    });

    it('PUT /api/tasks/:id/pin should not modify a done row for the current week', async () => {
      const agent = await setupWithTask();
      const taskId = (await agent.get('/api/tasks')).body.tasks[0].id;
      const weekRes = await agent.get('/api/assignments');
      const currentWeek = weekRes.body.weekStart;
      const { otherId } = await memberIds(agent);

      const row = weekRes.body.all.find(a => a.taskId === taskId);
      const complete = await agent.post('/api/assignments/' + row.id + '/complete');
      expect(complete.status).toBe(200);

      const res = await agent
        .put('/api/tasks/' + taskId + '/pin')
        .send({ pinnedToUserId: otherId, pinnedFromWeek: currentWeek, pinnedToWeek: currentWeek });
      expect(res.status).toBe(200);

      const after = await agent.get('/api/assignments');
      const rows = after.body.all.filter(a => a.taskId === taskId && a.weekStart === after.body.weekStart);
      expect(rows).toHaveLength(1);
      expect(rows[0].id).toBe(row.id);
      expect(rows[0].status).toBe('done');
      expect(rows[0].assignedToUserId).toBe(row.assignedToUserId);
    });
  });

  describe('Swap respond', () => {
    it('POST /api/swaps/:id/respond should reject invalid decision', async () => {
      const agent = request.agent(app);
      await createHousehold(agent);
      const res = await agent.post('/api/swaps/nonexistent/respond').send({ decision: 'maybe' });
      expect(res.status).toBe(400);
    });

    it('POST /api/swaps/:id/respond should reject non-existent swap', async () => {
      const agent = request.agent(app);
      await createHousehold(agent);
      const res = await agent.post('/api/swaps/nonexistent/respond').send({ decision: 'accept' });
      expect(res.status).toBe(404);
    });

    it('POST /api/swaps/:id/respond should accept a swap', async () => {
      const agent = request.agent(app);
      await createHousehold(agent);
      await agent.post('/api/tasks').send({ name: 'Task A', frequencyLabel: 'Semanal' });
      await agent.post('/api/tasks').send({ name: 'Task B', frequencyLabel: 'Semanal' });
      await agent.post('/api/assignments/generate');
      const week = await agent.get('/api/assignments');
      const all = week.body.all;
      const currentUserId = week.body.currentUserId;
      const myTask = all.find(a => a.assignedToUserId === currentUserId);
      const partnerTask = all.find(a => a.assignedToUserId !== currentUserId);
      const swap = await agent
        .post('/api/swaps')
        .send({ fromAssignmentId: myTask.id, toAssignmentId: partnerTask.id, message: 'swap' });
      const swapId = swap.body.swap.id;

      const partnerAgent = request.agent(app);
      await partnerAgent.post('/api/auth/login').send({ username: 'bob', password: 'pass456' });
      const res = await partnerAgent.post('/api/swaps/' + swapId + '/respond').send({ decision: 'accept', responseMessage: 'ok' });
      expect(res.status).toBe(200);
      expect(res.body.swap.status).toBe('accepted');
    });

    it('POST /api/swaps/:id/respond should deny a swap', async () => {
      const agent = request.agent(app);
      await createHousehold(agent);
      await agent.post('/api/tasks').send({ name: 'Task C', frequencyLabel: 'Semanal' });
      await agent.post('/api/tasks').send({ name: 'Task D', frequencyLabel: 'Semanal' });
      await agent.post('/api/assignments/generate');
      const week = await agent.get('/api/assignments');
      const all = week.body.all;
      const currentUserId = week.body.currentUserId;
      const myTask = all.find(a => a.assignedToUserId === currentUserId);
      const partnerTask = all.find(a => a.assignedToUserId !== currentUserId);
      const swap = await agent
        .post('/api/swaps')
        .send({ fromAssignmentId: myTask.id, toAssignmentId: partnerTask.id });
      const swapId = swap.body.swap.id;

      const partnerAgent = request.agent(app);
      await partnerAgent.post('/api/auth/login').send({ username: 'bob', password: 'pass456' });
      const res = await partnerAgent.post('/api/swaps/' + swapId + '/respond').send({ decision: 'deny' });
      expect(res.status).toBe(200);
      expect(res.body.swap.status).toBe('denied');
    });

    it('POST /api/swaps/:id/respond should reject already responded', async () => {
      const agent = request.agent(app);
      await createHousehold(agent);
      await agent.post('/api/tasks').send({ name: 'Task E', frequencyLabel: 'Semanal' });
      await agent.post('/api/tasks').send({ name: 'Task F', frequencyLabel: 'Semanal' });
      await agent.post('/api/assignments/generate');
      const week = await agent.get('/api/assignments');
      const all = week.body.all;
      const myTask = all.find(a => a.assignedToUserId === week.body.currentUserId);
      const partnerTask = all.find(a => a.assignedToUserId !== week.body.currentUserId);
      const swap = await agent
        .post('/api/swaps')
        .send({ fromAssignmentId: myTask.id, toAssignmentId: partnerTask.id });
      const swapId = swap.body.swap.id;

      const partnerAgent = request.agent(app);
      await partnerAgent.post('/api/auth/login').send({ username: 'bob', password: 'pass456' });
      await partnerAgent.post('/api/swaps/' + swapId + '/respond').send({ decision: 'accept' });
      const res = await partnerAgent.post('/api/swaps/' + swapId + '/respond').send({ decision: 'accept' });
      expect(res.status).toBe(400);
    });
  });

  describe('Complete assignment', () => {
    function authedAgentWithAssignments() {
      const agent = request.agent(app);
      return createHousehold(agent)
        .then(() => agent.post('/api/tasks').send({ name: 'My Task', frequencyLabel: 'Semanal' }))
        .then(() => agent.post('/api/assignments/generate'))
        .then(() => agent);
    }

    it('POST /api/assignments/:id/complete should mark task done', async () => {
      const agent = await authedAgentWithAssignments();
      const week = await agent.get('/api/assignments');
      const myTask = week.body.all.find(a => a.assignedToUserId === week.body.currentUserId);
      const res = await agent.post('/api/assignments/' + myTask.id + '/complete');
      expect(res.status).toBe(200);
      expect(res.body.assignment.status).toBe('done');
    });

    it('POST /api/assignments/:id/complete should reject non-existent task', async () => {
      const agent = await authedAgentWithAssignments();
      const res = await agent.post('/api/assignments/nonexistent/complete');
      expect(res.status).toBe(404);
    });

    it('POST /api/assignments/:id/complete should reject other users tasks', async () => {
      const agent = await authedAgentWithAssignments();
      const partnerAgent = request.agent(app);
      await partnerAgent.post('/api/auth/login').send({ username: 'bob', password: 'pass456' });
      const week = await agent.get('/api/assignments');
      const myTask = week.body.all.find(a => a.assignedToUserId === week.body.currentUserId);
      const res = await partnerAgent.post('/api/assignments/' + myTask.id + '/complete');
      expect(res.status).toBe(403);
    });

    it('POST /api/assignments/:id/complete should reject already done tasks', async () => {
      const agent = await authedAgentWithAssignments();
      const week = await agent.get('/api/assignments');
      const myTask = week.body.all.find(a => a.assignedToUserId === week.body.currentUserId);
      await agent.post('/api/assignments/' + myTask.id + '/complete');
      const res = await agent.post('/api/assignments/' + myTask.id + '/complete');
      expect(res.status).toBe(400);
    });
  });

  describe('Notification read', () => {
    function authedAgent() {
      const agent = request.agent(app);
      return createHousehold(agent).then(() => agent);
    }

    it('POST /api/notifications/:id/read should mark notification as read', async () => {
      const agent = await authedAgent();
      await agent.post('/api/tasks').send({ name: 'Notif Task', frequencyLabel: 'Semanal' });
      await agent.post('/api/assignments/generate');
      const week = await agent.get('/api/assignments');
      const myTask = week.body.all.find(a => a.assignedToUserId === week.body.currentUserId);
      await agent.post('/api/assignments/' + myTask.id + '/complete');

      const notifs = await agent.get('/api/notifications');
      const unread = notifs.body.notifications.filter(n => !n.read);
      if (unread.length > 0) {
        const res = await agent.post('/api/notifications/' + unread[0].id + '/read');
        expect(res.status).toBe(200);
        const refreshed = await agent.get('/api/notifications');
        const found = refreshed.body.notifications.find(n => n.id === unread[0].id);
        expect(found.read).toBe(true);
      }
    });
  });

  describe('Register validation', () => {
    it('POST /api/auth/register-household should reject member without name', async () => {
      const res = await request(app)
        .post('/api/auth/register-household')
        .send({ householdName: 'Test', members: [{ name: '', username: 'x', password: '1234' }] });
      expect(res.status).toBe(400);
    });

    it('POST /api/auth/register-household should reject duplicate username', async () => {
      const agent = request.agent(app);
      await createHousehold(agent);
      const res = await request(app)
        .post('/api/auth/register-household')
        .send({
          householdName: 'Other',
          members: [{ name: 'Charlie', username: 'alice', password: 'pass' }]
        });
      expect(res.status).toBe(400);
      expect(res.body.error).toContain('ya está en uso');
    });
  });

  describe('History with data', () => {
    function setupWithHistory() {
      const agent = request.agent(app);
      return createHousehold(agent)
        .then(() => agent.post('/api/tasks').send({ name: 'Hist Task', frequencyLabel: 'Semanal' }))
        .then(() => agent.post('/api/assignments/generate').send({ weekStart: '2024-01-07' }))
        .then(() => agent.post('/api/assignments/generate').send({ weekStart: '2024-01-14' }))
        .then(() => agent);
    }

    it('GET /api/weeks should list past weeks', async () => {
      const agent = await setupWithHistory();
      const res = await agent.get('/api/weeks');
      expect(res.status).toBe(200);
      expect(res.body.weeks.length).toBeGreaterThanOrEqual(2);
    });

    it('GET /api/history should return history for a specific week', async () => {
      const agent = await setupWithHistory();
      const res = await agent.get('/api/history?weekStart=2024-01-07');
      expect(res.status).toBe(200);
      expect(res.body.weekStart).toBe('2024-01-07');
      expect(res.body.byUser).toBeDefined();
    });
  });

  describe('Edit task with custom days', () => {
    function authedAgent() {
      const agent = request.agent(app);
      return createHousehold(agent).then(() => agent);
    }

    it('PUT /api/tasks/:id should update custom frequency', async () => {
      const agent = await authedAgent();
      const created = await agent
        .post('/api/tasks')
        .send({ name: 'Flex', frequencyLabel: 'Personalizado', customDays: '5' });
      const taskId = created.body.task.id;

      const res = await agent
        .put('/api/tasks/' + taskId)
        .send({ frequencyLabel: 'Personalizado', customDays: '10' });
      expect(res.status).toBe(200);
      expect(res.body.task.frequencyDays).toBe(10);
    });
  });

  describe('Celebration notification (all tasks done)', () => {
    function setupWithOneTaskEach() {
      const agent = request.agent(app);
      return createHousehold(agent)
        .then(() => agent.post('/api/tasks').send({ name: 'Single', frequencyLabel: 'Semanal' }))
        .then(() => agent.post('/api/tasks').send({ name: 'Second', frequencyLabel: 'Semanal' }))
        .then(() => agent.post('/api/assignments/generate'))
        .then(() => agent);
    }

    it('should notify partner when all tasks are completed', async () => {
      const agent = await setupWithOneTaskEach();
      const week = await agent.get('/api/assignments');
      const myTasks = week.body.all.filter(a => a.assignedToUserId === week.body.currentUserId);

      for (const t of myTasks) {
        await agent.post('/api/assignments/' + t.id + '/complete');
      }

      const partnerAgent = request.agent(app);
      await partnerAgent.post('/api/auth/login').send({ username: 'bob', password: 'pass456' });
      const notifs = await partnerAgent.get('/api/notifications');
      expect(notifs.body.notifications.length).toBeGreaterThanOrEqual(1);
      const infoNotif = notifs.body.notifications.find(n => n.type === 'info');
      expect(infoNotif).toBeDefined();
      expect(infoNotif.message).toContain('completó');
    });
  });

  describe('Global Tasks (authenticated)', () => {
    function authedAgent() {
      const agent = request.agent(app);
      return createHousehold(agent).then(() => agent);
    }

    it('GET /api/global-tasks should return empty list initially', async () => {
      const agent = await authedAgent();
      const res = await agent.get('/api/global-tasks');
      expect(res.status).toBe(200);
      expect(res.body.tasks).toEqual([]);
    });

    it('POST /api/global-tasks should create a task', async () => {
      const agent = await authedAgent();
      const res = await agent
        .post('/api/global-tasks')
        .send({ name: 'Fix leaking faucet', description: 'Kitchen sink' });
      expect(res.status).toBe(200);
      expect(res.body.task.name).toBe('Fix leaking faucet');
      expect(res.body.task.description).toBe('Kitchen sink');
      expect(res.body.task.status).toBe('pending');
    });

    it('POST /api/global-tasks should reject missing name', async () => {
      const agent = await authedAgent();
      const res = await agent
        .post('/api/global-tasks')
        .send({ description: 'No name here' });
      expect(res.status).toBe(400);
    });

    it('GET /api/global-tasks should list created tasks in reverse order', async () => {
      const agent = await authedAgent();
      await agent.post('/api/global-tasks').send({ name: 'Task A' });
      await agent.post('/api/global-tasks').send({ name: 'Task B' });
      const res = await agent.get('/api/global-tasks');
      expect(res.status).toBe(200);
      expect(res.body.tasks).toHaveLength(2);
      expect(res.body.tasks[0].name).toBe('Task B');
    });

    it('PUT /api/global-tasks/:id should update a task', async () => {
      const agent = await authedAgent();
      const created = await agent.post('/api/global-tasks').send({ name: 'Old name' });
      const taskId = created.body.task.id;

      const res = await agent
        .put('/api/global-tasks/' + taskId)
        .send({ name: 'New name', description: 'Updated' });
      expect(res.status).toBe(200);
      expect(res.body.task.name).toBe('New name');
      expect(res.body.task.description).toBe('Updated');
    });

    it('PUT /api/global-tasks/:id should return 404 for non-existent', async () => {
      const agent = await authedAgent();
      const res = await agent
        .put('/api/global-tasks/nonexistent')
        .send({ name: 'Nope' });
      expect(res.status).toBe(404);
    });

    it('POST /api/global-tasks/:id/toggle should mark task as done', async () => {
      const agent = await authedAgent();
      const created = await agent.post('/api/global-tasks').send({ name: 'Toggle me' });
      const taskId = created.body.task.id;

      const res = await agent.post('/api/global-tasks/' + taskId + '/toggle');
      expect(res.status).toBe(200);
      expect(res.body.task.status).toBe('done');
      expect(res.body.task.completedByUserName).toBe('Alice');
    });

    it('POST /api/global-tasks/:id/toggle should re-open a done task', async () => {
      const agent = await authedAgent();
      const created = await agent.post('/api/global-tasks').send({ name: 'Reopen me' });
      const taskId = created.body.task.id;

      await agent.post('/api/global-tasks/' + taskId + '/toggle');
      const res = await agent.post('/api/global-tasks/' + taskId + '/toggle');
      expect(res.status).toBe(200);
      expect(res.body.task.status).toBe('pending');
      expect(res.body.task.completedAt).toBeNull();
    });

    it('POST /api/global-tasks/:id/toggle should return 404 for non-existent', async () => {
      const agent = await authedAgent();
      const res = await agent.post('/api/global-tasks/nonexistent/toggle');
      expect(res.status).toBe(404);
    });

    it('DELETE /api/global-tasks/:id should delete a task', async () => {
      const agent = await authedAgent();
      const created = await agent.post('/api/global-tasks').send({ name: 'Delete me' });
      const taskId = created.body.task.id;

      const res = await agent.delete('/api/global-tasks/' + taskId);
      expect(res.status).toBe(200);

      const list = await agent.get('/api/global-tasks');
      expect(list.body.tasks).toHaveLength(0);
    });

    it('DELETE /api/global-tasks/:id should return 404 for non-existent', async () => {
      const agent = await authedAgent();
      const res = await agent.delete('/api/global-tasks/nonexistent');
      expect(res.status).toBe(404);
    });

    it('should not see other household global tasks', async () => {
      const agent1 = request.agent(app);
      await createHousehold(agent1);
      await agent1.post('/api/global-tasks').send({ name: 'Household 1 task' });

      const agent2 = request.agent(app);
      await agent2
        .post('/api/auth/register-household')
        .send({
          householdName: 'Other Home',
          members: [
            { name: 'Charlie', username: 'charlie', password: 'pass' },
            { name: 'Diana', username: 'diana', password: 'pass' }
          ]
        });

      const res = await agent2.get('/api/global-tasks');
      expect(res.body.tasks).toHaveLength(0);
    });
  });

  describe('Shopping list', () => {
    function authedAgent() {
      const agent = request.agent(app);
      return createHousehold(agent).then(() => agent);
    }

    it('GET /api/shopping-items should require auth', async () => {
      const res = await request(app).get('/api/shopping-items');
      expect(res.status).toBe(401);
    });

    it('POST /api/shopping-items should require auth', async () => {
      const res = await request(app)
        .post('/api/shopping-items')
        .send({ name: 'Leche' });
      expect(res.status).toBe(401);
    });

    it('DELETE /api/shopping-items/:id should require auth', async () => {
      const res = await request(app).delete('/api/shopping-items/some-id');
      expect(res.status).toBe(401);
    });

    it('GET /api/shopping-items should return empty list initially', async () => {
      const agent = await authedAgent();
      const res = await agent.get('/api/shopping-items');
      expect(res.status).toBe(200);
      expect(res.body.items).toEqual([]);
    });

    it('POST /api/shopping-items should reject missing name', async () => {
      const agent = await authedAgent();
      const res = await agent.post('/api/shopping-items').send({});
      expect(res.status).toBe(400);
      expect(res.body.error).toContain('nombre');
    });

    it('POST /api/shopping-items should reject blank/whitespace name', async () => {
      const agent = await authedAgent();
      const res = await agent.post('/api/shopping-items').send({ name: '   ' });
      expect(res.status).toBe(400);
    });

    it('POST /api/shopping-items should reject name over 100 chars', async () => {
      const agent = await authedAgent();
      const res = await agent.post('/api/shopping-items').send({ name: 'x'.repeat(101) });
      expect(res.status).toBe(400);
    });

    it('POST /api/shopping-items should create an item and trim the name', async () => {
      const agent = await authedAgent();
      const res = await agent.post('/api/shopping-items').send({ name: '  Leche  ' });
      expect(res.status).toBe(200);
      expect(res.body.item.name).toBe('Leche');
      expect(res.body.item.householdId).toBeDefined();
      expect(res.body.item.createdByUserId).toBeDefined();
      expect(res.body.item.createdAt).toBeDefined();
    });

    it('GET /api/shopping-items should return created items in insertion order', async () => {
      const agent = await authedAgent();
      await agent.post('/api/shopping-items').send({ name: 'Leche' });
      await agent.post('/api/shopping-items').send({ name: 'Pan' });
      const res = await agent.get('/api/shopping-items');
      expect(res.status).toBe(200);
      expect(res.body.items).toHaveLength(2);
      expect(res.body.items[0].name).toBe('Leche');
      expect(res.body.items[1].name).toBe('Pan');
    });

    it('should not see other household shopping items', async () => {
      const agent1 = request.agent(app);
      await createHousehold(agent1);
      await agent1.post('/api/shopping-items').send({ name: 'Household 1 item' });

      const agent2 = request.agent(app);
      await agent2
        .post('/api/auth/register-household')
        .send({
          householdName: 'Other Home',
          members: [
            { name: 'Charlie', username: 'charlie', password: 'pass' },
            { name: 'Diana', username: 'diana', password: 'pass' }
          ]
        });

      const res = await agent2.get('/api/shopping-items');
      expect(res.body.items).toHaveLength(0);
    });

    it('should not delete other household shopping item', async () => {
      const agent1 = request.agent(app);
      await createHousehold(agent1);
      const created = await agent1.post('/api/shopping-items').send({ name: 'Household 1 item' });
      const itemId = created.body.item.id;

      const agent2 = request.agent(app);
      await agent2
        .post('/api/auth/register-household')
        .send({
          householdName: 'Other Home',
          members: [
            { name: 'Charlie', username: 'charlie', password: 'pass' },
            { name: 'Diana', username: 'diana', password: 'pass' }
          ]
        });

      const res = await agent2.delete('/api/shopping-items/' + itemId);
      expect(res.status).toBe(404);
    });

    it('DELETE /api/shopping-items/:id should remove an item', async () => {
      const agent = await authedAgent();
      const created = await agent.post('/api/shopping-items').send({ name: 'Delete me' });
      const itemId = created.body.item.id;

      const res = await agent.delete('/api/shopping-items/' + itemId);
      expect(res.status).toBe(200);

      const list = await agent.get('/api/shopping-items');
      expect(list.body.items).toHaveLength(0);
    });

    it('DELETE /api/shopping-items/:id should return 404 for non-existent', async () => {
      const agent = await authedAgent();
      const res = await agent.delete('/api/shopping-items/nonexistent');
      expect(res.status).toBe(404);
    });
  });

  describe('Calendar events', () => {
    function authedAgent() {
      const agent = request.agent(app);
      return createHousehold(agent).then(() => agent);
    }

    function validPayload(overrides = {}) {
      return {
        title: 'Pago alquiler',
        description: 'Alquiler de septiembre',
        color: '#c1652f',
        startDate: '2026-09-20',
        endDate: '2026-09-20',
        startTime: null,
        endTime: null,
        allDay: true,
        ...overrides
      };
    }

    // Crea un hogar separado (Charlie/Diana) y devuelve su agente autenticado,
    // para los tests de aislamiento entre hogares (RF-14).
    function otherHouseholdAgent() {
      const agent = request.agent(app);
      return agent
        .post('/api/auth/register-household')
        .send({
          householdName: 'Other Home',
          members: [
            { name: 'Charlie', username: 'charlie', password: 'pass' },
            { name: 'Diana', username: 'diana', password: 'pass' }
          ]
        })
        .then(() => agent);
    }

    it('GET /api/calendar-events should require auth', async () => {
      const res = await request(app).get('/api/calendar-events?month=2026-09');
      expect(res.status).toBe(401);
    });

    it('POST /api/calendar-events should require auth', async () => {
      const res = await request(app)
        .post('/api/calendar-events')
        .send(validPayload());
      expect(res.status).toBe(401);
    });

    it('PUT /api/calendar-events/:id should require auth', async () => {
      const res = await request(app)
        .put('/api/calendar-events/some-id')
        .send(validPayload());
      expect(res.status).toBe(401);
    });

    it('DELETE /api/calendar-events/:id should require auth', async () => {
      const res = await request(app).delete('/api/calendar-events/some-id');
      expect(res.status).toBe(401);
    });

    it('GET /api/calendar-events?month=2026-09 should return empty events list initially', async () => {
      const agent = await authedAgent();
      const res = await agent.get('/api/calendar-events?month=2026-09');
      expect(res.status).toBe(200);
      expect(res.body.events).toEqual([]);
      expect(res.body.month).toBe('2026-09');
      expect(res.body.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(res.body.todayMonth).toMatch(/^\d{4}-\d{2}$/);
    });

    it('GET /api/calendar-events should reject invalid month format', async () => {
      const agent = await authedAgent();
      for (const bad of ['2026-9', '2026-13', 'septiembre', '2026', '']) {
        const res = await agent.get('/api/calendar-events?month=' + encodeURIComponent(bad));
        expect(res.status).toBe(400);
      }
    });

    it('POST /api/calendar-events should create an event with full shape and audit fields, without category (RF-02/RF-03)', async () => {
      const agent = await authedAgent();
      const res = await agent
        .post('/api/calendar-events')
        .send(validPayload({ startTime: '17:00', endTime: '18:00', allDay: false }));
      expect(res.status).toBe(200);
      const ev = res.body.event;
      expect(ev.id).toBeDefined();
      expect(ev.householdId).toBeDefined();
      expect(ev.title).toBe('Pago alquiler');
      expect(ev.description).toBe('Alquiler de septiembre');
      expect(ev.color).toBe('#c1652f');
      expect(ev.startDate).toBe('2026-09-20');
      expect(ev.endDate).toBe('2026-09-20');
      expect(ev.startTime).toBe('17:00');
      expect(ev.endTime).toBe('18:00');
      expect(ev.allDay).toBe(false);
      expect(ev.createdByUserId).toBeDefined();
      expect(ev.createdByUserName).toBeDefined();
      expect(ev.createdAt).toBeDefined();
      expect(ev.updatedAt).toBeDefined();
      // RF-02: los eventos no llevan categoría ni clasificación de ningún tipo.
      expect(ev.category).toBeUndefined();
      expect(ev.type).toBeUndefined();
    });

    it('POST /api/calendar-events should store null times when absent', async () => {
      const agent = await authedAgent();
      const res = await agent
        .post('/api/calendar-events')
        .send(validPayload({ startTime: undefined, endTime: undefined }));
      expect(res.status).toBe(200);
      expect(res.body.event.startTime).toBeNull();
      expect(res.body.event.endTime).toBeNull();
    });

    it('GET /api/calendar-events should return exactly one record for a six-day event (RF-07)', async () => {
      const agent = await authedAgent();
      const created = await agent
        .post('/api/calendar-events')
        .send(validPayload({ startDate: '2026-09-20', endDate: '2026-09-25' }));
      const eventId = created.body.event.id;

      const res = await agent.get('/api/calendar-events?month=2026-09');
      expect(res.status).toBe(200);
      expect(res.body.events).toHaveLength(1);
      expect(res.body.events[0].id).toBe(eventId);
      expect(res.body.events[0].startDate).toBe('2026-09-20');
      expect(res.body.events[0].endDate).toBe('2026-09-25');
    });

    it('GET /api/calendar-events should include boundary-touching events and exclude others (RF-01)', async () => {
      const agent = await authedAgent();
      // A: dentro del mes; B: toca el inicio (termina el 1°); C: toca el fin
      // (arranca el 30); D: completamente fuera (octubre).
      const a = await agent.post('/api/calendar-events').send(validPayload({ startDate: '2026-09-10', endDate: '2026-09-15' }));
      const b = await agent.post('/api/calendar-events').send(validPayload({ title: 'Toca inicio', startDate: '2026-08-31', endDate: '2026-09-01' }));
      const c = await agent.post('/api/calendar-events').send(validPayload({ title: 'Toca fin', startDate: '2026-09-30', endDate: '2026-10-05' }));
      await agent.post('/api/calendar-events').send(validPayload({ title: 'Octubre', startDate: '2026-10-01', endDate: '2026-10-03' }));

      const res = await agent.get('/api/calendar-events?month=2026-09');
      expect(res.status).toBe(200);
      const ids = res.body.events.map(e => e.id).sort();
      expect(ids).toEqual([a.body.event.id, b.body.event.id, c.body.event.id].sort());
    });

    it('GET /api/calendar-events should return the same single record for both months of a cross-month event (RF-08)', async () => {
      const agent = await authedAgent();
      const created = await agent
        .post('/api/calendar-events')
        .send(validPayload({ startDate: '2026-09-28', endDate: '2026-10-04' }));
      const eventId = created.body.event.id;

      const inSept = await agent.get('/api/calendar-events?month=2026-09');
      expect(inSept.body.events).toHaveLength(1);
      expect(inSept.body.events[0].id).toBe(eventId);

      const inOct = await agent.get('/api/calendar-events?month=2026-10');
      expect(inOct.body.events).toHaveLength(1);
      expect(inOct.body.events[0].id).toBe(eventId);
    });

    it('POST /api/calendar-events should reject missing title (RF-15) and not create an event', async () => {
      const agent = await authedAgent();
      const res = await agent
        .post('/api/calendar-events')
        .send(validPayload({ title: undefined }));
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('El título es obligatorio.');

      const list = await agent.get('/api/calendar-events?month=2026-09');
      expect(list.body.events).toHaveLength(0);
    });

    it('POST /api/calendar-events should reject blank title (RF-15)', async () => {
      const agent = await authedAgent();
      const res = await agent
        .post('/api/calendar-events')
        .send(validPayload({ title: '   ' }));
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('El título es obligatorio.');
    });

    it('POST /api/calendar-events should reject end date before start date (RF-15)', async () => {
      const agent = await authedAgent();
      const res = await agent
        .post('/api/calendar-events')
        .send(validPayload({ startDate: '2026-09-25', endDate: '2026-09-20' }));
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('La fecha de fin no puede ser anterior a la de inicio.');
    });

    it('POST /api/calendar-events should reject all-day events with times (RF-15)', async () => {
      const agent = await authedAgent();
      const res = await agent
        .post('/api/calendar-events')
        .send(validPayload({ allDay: true, startTime: '17:00', endTime: '18:00' }));
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Un evento de todo el día no puede tener horario.');
    });

    it('POST /api/calendar-events should reject invalid date format (RF-15)', async () => {
      const agent = await authedAgent();
      const res = await agent
        .post('/api/calendar-events')
        .send(validPayload({ startDate: '2026-13-45' }));
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Formato de fecha inválido.');
    });

    it('POST /api/calendar-events should reject invalid time format (RF-15)', async () => {
      const agent = await authedAgent();
      const res = await agent
        .post('/api/calendar-events')
        .send(validPayload({ startTime: '25:99', endTime: '18:00' }));
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Formato de fecha inválido.');
    });

    it('POST /api/calendar-events should reject a color outside the palette (design.md)', async () => {
      const agent = await authedAgent();
      const res = await agent
        .post('/api/calendar-events')
        .send(validPayload({ color: '#ffffff' }));
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Color inválido.');
    });

    it('should expose the exact 10-color palette from design.md', () => {
      expect(CALENDAR_COLORS).toEqual([
        '#c1652f', '#7a6bb5', '#6f8f6a', '#a4512f', '#3a7d82',
        '#b5853f', '#5d7fb0', '#8a5f9e', '#c0392b', '#7f8c6a'
      ]);
    });

    it('PUT /api/calendar-events/:id should update event fields and keep audit identity', async () => {
      const agent = await authedAgent();
      const created = await agent.post('/api/calendar-events').send(validPayload());
      const eventId = created.body.event.id;

      const res = await agent
        .put('/api/calendar-events/' + eventId)
        .send(validPayload({ title: 'Pago alquiler actualizado', color: '#7a6bb5', startDate: '2026-09-21', endDate: '2026-09-21' }));
      expect(res.status).toBe(200);
      expect(res.body.event.id).toBe(eventId);
      expect(res.body.event.title).toBe('Pago alquiler actualizado');
      expect(res.body.event.color).toBe('#7a6bb5');
      expect(res.body.event.startDate).toBe('2026-09-21');
      expect(res.body.event.createdByUserId).toBe(created.body.event.createdByUserId);
      expect(res.body.event.createdAt).toBe(created.body.event.createdAt);
      expect(res.body.event.updatedAt).toBeDefined();
    });

    it('PUT /api/calendar-events/:id should apply the same RF-15 contract as POST', async () => {
      const agent = await authedAgent();
      const created = await agent.post('/api/calendar-events').send(validPayload());
      const eventId = created.body.event.id;

      const res = await agent
        .put('/api/calendar-events/' + eventId)
        .send(validPayload({ startDate: '2026-09-25', endDate: '2026-09-20' }));
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('La fecha de fin no puede ser anterior a la de inicio.');
    });

    it('PUT /api/calendar-events/:id should return 404 for non-existent event', async () => {
      const agent = await authedAgent();
      const res = await agent
        .put('/api/calendar-events/nonexistent')
        .send(validPayload());
      expect(res.status).toBe(404);
    });

    it('DELETE /api/calendar-events/:id should remove an event', async () => {
      const agent = await authedAgent();
      const created = await agent.post('/api/calendar-events').send(validPayload());
      const eventId = created.body.event.id;

      const res = await agent.delete('/api/calendar-events/' + eventId);
      expect(res.status).toBe(200);

      const list = await agent.get('/api/calendar-events?month=2026-09');
      expect(list.body.events).toHaveLength(0);
    });

    it('DELETE /api/calendar-events/:id should return 404 for non-existent event', async () => {
      const agent = await authedAgent();
      const res = await agent.delete('/api/calendar-events/nonexistent');
      expect(res.status).toBe(404);
    });

    it('should not leak events across households (RF-14)', async () => {
      const agent1 = await authedAgent();
      const created = await agent1.post('/api/calendar-events').send(validPayload());

      const agent2 = await otherHouseholdAgent();
      const res = await agent2.get('/api/calendar-events?month=2026-09');
      expect(res.status).toBe(200);
      expect(res.body.events).toHaveLength(0);

      // El evento del hogar 1 sigue intacto para su hogar.
      const mine = await agent1.get('/api/calendar-events?month=2026-09');
      expect(mine.body.events.map(e => e.id)).toContain(created.body.event.id);
    });

    it('should return 404 when editing or deleting another household event (RF-14)', async () => {
      const agent1 = await authedAgent();
      const created = await agent1.post('/api/calendar-events').send(validPayload());
      const eventId = created.body.event.id;

      const agent2 = await otherHouseholdAgent();
      const put = await agent2
        .put('/api/calendar-events/' + eventId)
        .send(validPayload());
      expect(put.status).toBe(404);

      const del = await agent2.delete('/api/calendar-events/' + eventId);
      expect(del.status).toBe(404);
    });

    it('should let another member of the same household see and edit the event (RF-14)', async () => {
      const alice = await authedAgent();
      const created = await alice.post('/api/calendar-events').send(validPayload());
      const eventId = created.body.event.id;

      // Bob es del MISMO hogar (mismo TEST_DB) y no debe tener restricción de propiedad.
      const bob = request.agent(app);
      await bob.post('/api/auth/login').send({ username: 'bob', password: 'pass456' });

      const seen = await bob.get('/api/calendar-events?month=2026-09');
      expect(seen.status).toBe(200);
      expect(seen.body.events.map(e => e.id)).toContain(eventId);

      const edited = await bob
        .put('/api/calendar-events/' + eventId)
        .send(validPayload({ title: 'Editado por Bob' }));
      expect(edited.status).toBe(200);
      expect(edited.body.event.title).toBe('Editado por Bob');

      const deleted = await bob.delete('/api/calendar-events/' + eventId);
      expect(deleted.status).toBe(200);
    });
  });

  describe('Versus', () => {
    function authedAgent() {
      const agent = request.agent(app);
      return createHousehold(agent).then(() => agent);
    }

    // Crea un hogar separado (Charlie/Diana) y devuelve su agente autenticado,
    // para los tests de aislamiento entre hogares (RF-01/RF-03).
    function otherHouseholdAgent() {
      const agent = request.agent(app);
      return agent
        .post('/api/auth/register-household')
        .send({
          householdName: 'Other Home',
          members: [
            { name: 'Charlie', username: 'charlie', password: 'pass' },
            { name: 'Diana', username: 'diana', password: 'pass' }
          ]
        })
        .then(() => agent);
    }

    // Bob pertenece al MISMO hogar que Alice (mismo TEST_DB); se autentica
    // aparte para los tests de ownership (RF-03).
    function partnerAgent() {
      const agent = request.agent(app);
      return agent
        .post('/api/auth/login')
        .send({ username: 'bob', password: 'pass456' })
        .then(() => agent);
    }

    it('GET /api/versus should require auth', async () => {
      const res = await request(app).get('/api/versus');
      expect(res.status).toBe(401);
    });

    it('POST /api/versus should require auth', async () => {
      const res = await request(app).post('/api/versus').send({ text: 'X' });
      expect(res.status).toBe(401);
    });

    it('DELETE /api/versus/:id should require auth', async () => {
      const res = await request(app).delete('/api/versus/some-id');
      expect(res.status).toBe(401);
    });

    it('GET /api/versus should return an empty board initially (RF-01)', async () => {
      const agent = await authedAgent();
      const res = await agent.get('/api/versus');
      expect(res.status).toBe(200);
      expect(res.body.cards).toEqual([]);
    });

    it('POST /api/versus should create a card with the server-derived partner (RF-02)', async () => {
      const agent = await authedAgent();
      const me = await agent.get('/api/me');
      const alice = me.body.user;
      const bob = me.body.members.find(m => m.name === 'Bob');

      const res = await agent.post('/api/versus').send({ text: 'Deja la luz prendida' });
      expect(res.status).toBe(201);
      expect(res.body.card.creatorUserId).toBe(alice.id);
      expect(res.body.card.creatorUserName).toBe('Alice');
      expect(res.body.card.targetUserId).toBe(bob.id);
    });

    it('POST /api/versus should ignore a client-supplied targetUserId (RF-02)', async () => {
      const agent = await authedAgent();
      const me = await agent.get('/api/me');
      const bob = me.body.members.find(m => m.name === 'Bob');

      const res = await agent
        .post('/api/versus')
        .send({ text: 'X', targetUserId: 'malicious-id' });
      expect(res.status).toBe(201);
      expect(res.body.card.targetUserId).toBe(bob.id);
      expect(res.body.card.targetUserId).not.toBe('malicious-id');
    });

    it('POST /api/versus should reject missing text (RF-02) and not create a card', async () => {
      const agent = await authedAgent();
      const res = await agent.post('/api/versus').send({});
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Escribí la prueba sobre tu pareja.');

      const list = await agent.get('/api/versus');
      expect(list.body.cards).toHaveLength(0);
    });

    it('POST /api/versus should reject blank/whitespace text (RF-02) and not create a card', async () => {
      const agent = await authedAgent();
      const res = await agent.post('/api/versus').send({ text: '   ' });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Escribí la prueba sobre tu pareja.');

      const list = await agent.get('/api/versus');
      expect(list.body.cards).toHaveLength(0);
    });

    it('POST /api/versus should reject text over 200 chars (RF-02) and not create a card', async () => {
      const agent = await authedAgent();
      const res = await agent.post('/api/versus').send({ text: 'x'.repeat(201) });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('La prueba no puede tener más de 200 caracteres.');

      const list = await agent.get('/api/versus');
      expect(list.body.cards).toHaveLength(0);
    });

    it('POST /api/versus should accept a text of exactly 200 characters (RF-02 boundary)', async () => {
      const agent = await authedAgent();
      const res = await agent.post('/api/versus').send({ text: 'x'.repeat(200) });
      expect(res.status).toBe(201);
      expect(res.body.card.text).toBe('x'.repeat(200));
    });

    it('POST /api/versus should trim the stored text (RF-02)', async () => {
      const agent = await authedAgent();
      const res = await agent
        .post('/api/versus')
        .send({ text: '  se ríe de su propio chiste  ' });
      expect(res.status).toBe(201);
      expect(res.body.card.text).toBe('se ríe de su propio chiste');

      const list = await agent.get('/api/versus');
      expect(list.body.cards[0].text).toBe('se ríe de su propio chiste');
    });

    it('POST /api/versus should reject a single-member household (RF-02/D3)', async () => {
      const agent = request.agent(app);
      await agent.post('/api/auth/register-household').send({
        householdName: 'Solo Home',
        members: [{ name: 'Alice', username: 'alice', password: 'pass123' }]
      });

      const res = await agent.post('/api/versus').send({ text: 'Solo yo' });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Para usar Versus hace falta que el hogar tenga dos integrantes.');

      const list = await agent.get('/api/versus');
      expect(list.body.cards).toHaveLength(0);
    });

    it('GET /api/versus should return cards ascending by createdAt (RF-01)', async () => {
      const agent = request.agent(app);
      const reg = await createHousehold(agent);
      const householdId = reg.body.household.id;

      // Sembramos dos cards con createdAt bien distintos directo en la base
      // (no pasan por POST para no depender del reloj del servidor).
      transaction(data => {
        data.versusCards = [
          {
            id: 'seed-oldest',
            householdId,
            text: 'primera',
            creatorUserId: 'u-alice',
            creatorUserName: 'Alice',
            targetUserId: 'u-bob',
            createdAt: '2026-01-01T10:00:00.000Z'
          },
          {
            id: 'seed-newest',
            householdId,
            text: 'segunda',
            creatorUserId: 'u-alice',
            creatorUserName: 'Alice',
            targetUserId: 'u-bob',
            createdAt: '2026-01-02T10:00:00.000Z'
          }
        ];
      });

      const res = await agent.get('/api/versus');
      expect(res.status).toBe(200);
      expect(res.body.cards.map(c => c.id)).toEqual(['seed-oldest', 'seed-newest']);
    });

    it('should not leak versus cards across households (RF-01)', async () => {
      const agent1 = await authedAgent();
      await agent1.post('/api/versus').send({ text: 'Del hogar 1' });

      const agent2 = await otherHouseholdAgent();
      const res = await agent2.get('/api/versus');
      expect(res.status).toBe(200);
      expect(res.body.cards).toHaveLength(0);
    });

    it('DELETE /api/versus/:id should remove the creator card (RF-03)', async () => {
      const agent = await authedAgent();
      const created = await agent.post('/api/versus').send({ text: 'Borra esto' });
      const cardId = created.body.card.id;

      const del = await agent.delete('/api/versus/' + cardId);
      expect(del.status).toBe(200);
      expect(del.body).toEqual({ ok: true });

      const list = await agent.get('/api/versus');
      expect(list.body.cards).toHaveLength(0);
    });

    it('DELETE /api/versus/:id should forbid the partner and keep the card (RF-03)', async () => {
      const agent = await authedAgent();
      const created = await agent.post('/api/versus').send({ text: 'Se duerme en el sillón' });
      const cardId = created.body.card.id;

      const bob = await partnerAgent();
      const del = await bob.delete('/api/versus/' + cardId);
      expect(del.status).toBe(403);
      expect(del.body.error).toBe('Solo quien creó la prueba puede eliminarla.');

      const list = await agent.get('/api/versus');
      expect(list.body.cards).toHaveLength(1);
      expect(list.body.cards[0].id).toBe(cardId);
    });

    it('DELETE /api/versus/:id should return 404 for an unknown id (RF-03)', async () => {
      const agent = await authedAgent();
      const res = await agent.delete('/api/versus/nonexistent');
      expect(res.status).toBe(404);
      expect(res.body.error).toBe('Prueba no encontrada.');
    });

    it('should return 404 when deleting another household card and not leak it (RF-03)', async () => {
      const agent1 = await authedAgent();
      const created = await agent1.post('/api/versus').send({ text: 'Del hogar 1' });
      const cardId = created.body.card.id;

      const agent2 = await otherHouseholdAgent();
      const del = await agent2.delete('/api/versus/' + cardId);
      expect(del.status).toBe(404);
      expect(del.body.error).toBe('Prueba no encontrada.');

      const mine = await agent1.get('/api/versus');
      expect(mine.body.cards.map(c => c.id)).toContain(cardId);
    });

    it('POST /api/versus should persist exactly the seven RF-04 fields with matching types', async () => {
      const agent = await authedAgent();
      const created = await agent.post('/api/versus').send({ text: 'Deja la luz prendida' });
      expect(created.status).toBe(201);

      const card = created.body.card;
      expect(Object.keys(card).sort()).toEqual([
        'createdAt',
        'creatorUserId',
        'creatorUserName',
        'householdId',
        'id',
        'targetUserId',
        'text'
      ]);
      expect(typeof card.id).toBe('string');
      expect(typeof card.householdId).toBe('string');
      expect(typeof card.text).toBe('string');
      expect(typeof card.creatorUserId).toBe('string');
      expect(typeof card.creatorUserName).toBe('string');
      expect(typeof card.targetUserId).toBe('string');
      expect(card.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);

      // El registro persistido debe ser idéntico a lo que devolvió la API.
      const persisted = load().versusCards[0];
      expect(persisted).toEqual(card);
    });

    it('POST /api/versus should store script text verbatim (RF-07 — escaping is render-side)', async () => {
      const agent = await authedAgent();
      const xss = '<script>alert(1)</script>';
      const created = await agent.post('/api/versus').send({ text: xss });
      expect(created.status).toBe(201);

      const list = await agent.get('/api/versus');
      expect(list.body.cards[0].text).toBe(xss);
      expect(load().versusCards[0].text).toBe(xss);
    });
  });

  describe('Nombres API', () => {
    function authedAgent() {
      const agent = request.agent(app);
      return createHousehold(agent).then(() => agent);
    }

    function partnerAgent() {
      const agent = request.agent(app);
      return agent
        .post('/api/auth/login')
        .send({ username: 'bob', password: 'pass456' })
        .then(() => agent);
    }

    function otherHouseholdAgent() {
      const agent = request.agent(app);
      return agent
        .post('/api/auth/register-household')
        .send({
          householdName: 'Other Home',
          members: [
            { name: 'Charlie', username: 'charlie', password: 'pass' },
            { name: 'Diana', username: 'diana', password: 'pass' }
          ]
        })
        .then(() => agent);
    }

    function postName(agent, name) {
      return agent.post('/api/baby-names').send({ name });
    }

    it('should require auth on all four routes', async () => {
      expect((await request(app).get('/api/baby-names')).status).toBe(401);
      expect((await request(app).post('/api/baby-names').send({ name: 'Ana' })).status).toBe(401);
      expect((await request(app).put('/api/baby-names/id/score').send({ score: 5 })).status).toBe(401);
      expect((await request(app).delete('/api/baby-names/id')).status).toBe(401);
    });

    it('GET /api/baby-names should return an empty list initially', async () => {
      const agent = await authedAgent();
      const res = await agent.get('/api/baby-names');
      expect(res.status).toBe(200);
      expect(res.body.names).toEqual([]);
    });

    it('POST /api/baby-names should reject missing, blank and overlong names', async () => {
      const agent = await authedAgent();
      const missing = await agent.post('/api/baby-names').send({});
      expect(missing.status).toBe(400);
      expect(missing.body.error).toBe('Escribí un nombre.');

      const blank = await postName(agent, '   ');
      expect(blank.status).toBe(400);
      expect(blank.body.error).toBe('Escribí un nombre.');

      const long = await postName(agent, 'x'.repeat(61));
      expect(long.status).toBe(400);
      expect(long.body.error).toBe('El nombre no puede tener más de 60 caracteres.');

      const list = await agent.get('/api/baby-names');
      expect(list.body.names).toHaveLength(0);
    });

    it('POST /api/baby-names should trim, accept exactly 60 chars and persist the item shape', async () => {
      const agent = await authedAgent();
      const me = await agent.get('/api/me');
      const created = await postName(agent, '  ' + 'x'.repeat(60) + '  ');
      expect(created.status).toBe(201);

      const item = created.body.item;
      expect(Object.keys(item).sort()).toEqual([
        'createdAt',
        'createdByUserId',
        'createdByUserName',
        'householdId',
        'id',
        'name',
        'scores'
      ]);
      expect(item.name).toBe('x'.repeat(60));
      expect(item.householdId).toBe(me.body.user.householdId);
      expect(item.createdByUserId).toBe(me.body.user.id);
      expect(item.createdByUserName).toBe('Alice');
      expect(item.scores).toEqual({});
      expect(item.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      expect(load().babyNames[0]).toEqual(item);
    });

    it('should let both household members score the same name, including its author', async () => {
      const agent = await authedAgent();
      const bob = await partnerAgent();
      const created = await postName(agent, 'Ana');
      const id = created.body.item.id;
      const me = await agent.get('/api/me');

      const mine = await agent.put(`/api/baby-names/${id}/score`).send({ score: 4 });
      expect(mine.status).toBe(200);
      const theirs = await bob.put(`/api/baby-names/${id}/score`).send({ score: 5 });
      expect(theirs.status).toBe(200);

      const meId = me.body.user.id;
      const bobId = me.body.members.find(m => m.name === 'Bob').id;
      expect(theirs.body.item.scores[meId]).toBe(4);
      expect(theirs.body.item.scores[bobId]).toBe(5);

      const list = await agent.get('/api/baby-names');
      expect(list.body.names[0].scores[meId] + list.body.names[0].scores[bobId]).toBe(9);
    });

    it('should ignore a forged userId in the score body and write only the caller score', async () => {
      const agent = await authedAgent();
      const bob = await partnerAgent();
      const id = (await postName(agent, 'Ana')).body.item.id;
      const me = await agent.get('/api/me');
      const callerId = me.body.user.id;
      const partnerId = me.body.members.find(m => m.name === 'Bob').id;

      const res = await agent.put(`/api/baby-names/${id}/score`).send({ score: 4, userId: partnerId });
      expect(res.status).toBe(200);
      expect(res.body.item.scores).toEqual({ [callerId]: 4 });
      expect(res.body.item.scores[partnerId]).toBeUndefined();

      const list = await bob.get('/api/baby-names');
      expect(list.body.names[0].scores).toEqual({ [callerId]: 4 });
    });

    it('should replace an existing score for the same user', async () => {
      const agent = await authedAgent();
      const id = (await postName(agent, 'Ana')).body.item.id;
      await agent.put(`/api/baby-names/${id}/score`).send({ score: 2 });
      const res = await agent.put(`/api/baby-names/${id}/score`).send({ score: 5 });
      const me = await agent.get('/api/me');
      expect(res.body.item.scores[me.body.user.id]).toBe(5);
      expect(Object.keys(res.body.item.scores)).toHaveLength(1);
    });

    it('GET /api/baby-names should sink vetoes and rank by descending total', async () => {
      const agent = await authedAgent();
      const bob = await partnerAgent();
      const low = (await postName(agent, 'Baja')).body.item.id;
      const high = (await postName(agent, 'Alta')).body.item.id;
      const vetoed = (await postName(bob, 'Vetada')).body.item.id;

      await agent.put(`/api/baby-names/${low}/score`).send({ score: 1 });
      await bob.put(`/api/baby-names/${low}/score`).send({ score: 1 });
      await agent.put(`/api/baby-names/${high}/score`).send({ score: 5 });
      await bob.put(`/api/baby-names/${high}/score`).send({ score: 5 });
      await agent.put(`/api/baby-names/${vetoed}/score`).send({ score: 5 });
      await bob.put(`/api/baby-names/${vetoed}/score`).send({ score: -1 });

      const res = await agent.get('/api/baby-names');
      expect(res.body.names.map(n => n.id)).toEqual([high, low, vetoed]);
    });

    it('PUT score should reject 0, 6, strings and floats with the pinned error', async () => {
      const agent = await authedAgent();
      const id = (await postName(agent, 'Ana')).body.item.id;
      const error = 'Puntaje inválido. Usá -1, 1, 2, 3, 4 o 5.';

      for (const bad of [0, 6, '5', 1.5, null, true]) {
        const res = await agent.put(`/api/baby-names/${id}/score`).send({ score: bad });
        expect(res.status).toBe(400);
        expect(res.body.error).toBe(error);
      }

      const list = await agent.get('/api/baby-names');
      expect(list.body.names[0].scores).toEqual({});
    });

    it('should isolate names by household on read, score and delete', async () => {
      const agent1 = await authedAgent();
      const created = await postName(agent1, 'Ana');
      const id = created.body.item.id;
      await agent1.put(`/api/baby-names/${id}/score`).send({ score: 5 });

      const agent2 = await otherHouseholdAgent();
      expect((await agent2.get('/api/baby-names')).body.names).toEqual([]);
      const scored = await agent2.put(`/api/baby-names/${id}/score`).send({ score: 1 });
      expect(scored.status).toBe(404);
      expect(scored.body.error).toBe('Nombre no encontrado.');
      const deleted = await agent2.delete('/api/baby-names/' + id);
      expect(deleted.status).toBe(404);
      expect(deleted.body.error).toBe('Nombre no encontrado.');

      const mine = await agent1.get('/api/baby-names');
      expect(mine.body.names).toHaveLength(1);
      expect(Object.values(mine.body.names[0].scores)).toEqual([5]);
    });

    it('should let either member delete any name in the household', async () => {
      const agent = await authedAgent();
      const bob = await partnerAgent();
      const byAlice = (await postName(agent, 'Ana')).body.item.id;
      const byBob = (await postName(bob, 'Luis')).body.item.id;

      const fromBob = await bob.delete('/api/baby-names/' + byAlice);
      expect(fromBob.status).toBe(200);
      expect(fromBob.body).toEqual({ ok: true });
      const fromAlice = await agent.delete('/api/baby-names/' + byBob);
      expect(fromAlice.status).toBe(200);
      expect(fromAlice.body).toEqual({ ok: true });

      expect((await agent.get('/api/baby-names')).body.names).toEqual([]);
    });

    it('should return 404 for unknown ids on score and delete', async () => {
      const agent = await authedAgent();
      const scored = await agent.put('/api/baby-names/nonexistent/score').send({ score: 5 });
      expect(scored.status).toBe(404);
      expect(scored.body.error).toBe('Nombre no encontrado.');
      const deleted = await agent.delete('/api/baby-names/nonexistent');
      expect(deleted.status).toBe(404);
      expect(deleted.body.error).toBe('Nombre no encontrado.');
    });

    it('should work with older data.json files that have no babyNames key', async () => {
      const agent = await authedAgent();
      transaction(data => { delete data.babyNames; });
      expect((await agent.get('/api/baby-names')).body.names).toEqual([]);

      const created = await postName(agent, 'Ana');
      expect(created.status).toBe(201);
      expect((await agent.get('/api/baby-names')).body.names).toHaveLength(1);
    });
  });
  describe('Household modules, roles and intros', () => {
    const { DEFAULT_MODULES, INTRO_SECTIONS } = require('../db/modules');

    function authedAgent() {
      const agent = request.agent(app);
      return createHousehold(agent).then(() => agent);
    }

    function partnerAgent() {
      const agent = request.agent(app);
      return agent
        .post('/api/auth/login')
        .send({ username: 'bob', password: 'pass456' })
        .then(() => agent);
    }

    function otherHouseholdAgent() {
      const agent = request.agent(app);
      return agent
        .post('/api/auth/register-household')
        .send({
          householdName: 'Other Home',
          members: [
            { name: 'Charlie', username: 'charlie', password: 'pass' },
            { name: 'Diana', username: 'diana', password: 'pass' }
          ]
        })
        .then(() => agent);
    }

    // Demotes Bob to member directly in the DB.
    function makeBobMember() {
      transaction(data => {
        data.users.find(u => u.username === 'bob').role = 'member';
      });
    }

    function userId(username) {
      return load().users.find(u => u.username === username).id;
    }

    describe('Registration', () => {
      it('sets default modules, admin roles and empty seenIntros', async () => {
        const agent = await authedAgent();
        const data = load();
        expect(data.households[0].modules).toEqual(DEFAULT_MODULES);
        data.users.forEach(u => {
          expect(u.role).toBe('admin');
          expect(u.seenIntros).toEqual([]);
        });

        const me = await agent.get('/api/me');
        expect(me.status).toBe(200);
        expect(me.body.household.modules).toEqual(DEFAULT_MODULES);
        expect(me.body.user.role).toBe('admin');
        expect(me.body.user.seenIntros).toEqual([]);
        me.body.members.forEach(m => {
          expect(m.role).toBe('admin');
          expect(m.seenIntros).toBeUndefined();
        });
      });

      it('normalizes legacy records lazily on read', async () => {
        const agent = await authedAgent();
        transaction(data => {
          delete data.households[0].modules;
          data.users.forEach(u => { delete u.role; delete u.seenIntros; });
        });
        const me = await agent.get('/api/me');
        expect(me.body.household.modules).toEqual(DEFAULT_MODULES);
        expect(me.body.user.role).toBe('admin');
        expect(me.body.user.seenIntros).toEqual(INTRO_SECTIONS);
      });
    });

    describe('PUT /api/household/modules', () => {
      it('requires auth', async () => {
        const res = await request(app).put('/api/household/modules').send({ modules: [] });
        expect(res.status).toBe(401);
      });

      it('lets an admin update modules (deduped, canonical order)', async () => {
        const agent = await authedAgent();
        const res = await agent
          .put('/api/household/modules')
          .send({ modules: ['names', 'calendar', 'versus', 'calendar'] });
        expect(res.status).toBe(200);
        expect(res.body.household.modules).toEqual(['calendar', 'versus', 'names']);
        expect((await agent.get('/api/me')).body.household.modules).toEqual(['calendar', 'versus', 'names']);
      });

      it('allows disabling every module', async () => {
        const agent = await authedAgent();
        const res = await agent.put('/api/household/modules').send({ modules: [] });
        expect(res.status).toBe(200);
        expect(res.body.household.modules).toEqual([]);
      });

      it('rejects a non-admin member with 403', async () => {
        await authedAgent();
        makeBobMember();
        const bob = await partnerAgent();
        const res = await bob.put('/api/household/modules').send({ modules: ['calendar'] });
        expect(res.status).toBe(403);
        expect(res.body.error).toBe('not_admin');
        expect(load().households[0].modules).toEqual(DEFAULT_MODULES);
      });

      it('rejects unknown ids and non-array bodies with 400', async () => {
        const agent = await authedAgent();
        const unknown = await agent.put('/api/household/modules').send({ modules: ['calendar', 'bogus'] });
        expect(unknown.status).toBe(400);
        expect(unknown.body.error).toBe('invalid_module');
        const notArray = await agent.put('/api/household/modules').send({ modules: 'calendar' });
        expect(notArray.status).toBe(400);
        expect(notArray.body.error).toBe('invalid_module');
        expect(load().households[0].modules).toEqual(DEFAULT_MODULES);
      });

      it('does not affect other households', async () => {
        const alice = await authedAgent();
        const other = await otherHouseholdAgent();
        await alice.put('/api/household/modules').send({ modules: ['versus'] });
        expect((await other.get('/api/me')).body.household.modules).toEqual(DEFAULT_MODULES);
      });
    });

    describe('PUT /api/household/members/:id/role', () => {
      it('requires auth', async () => {
        const res = await request(app).put('/api/household/members/x/role').send({ role: 'member' });
        expect(res.status).toBe(401);
      });

      it('lets an admin demote and promote a member', async () => {
        const agent = await authedAgent();
        const bobId = userId('bob');

        const demoted = await agent.put(`/api/household/members/${bobId}/role`).send({ role: 'member' });
        expect(demoted.status).toBe(200);
        expect(demoted.body.members).toHaveLength(2);
        expect(demoted.body.members.find(m => m.id === bobId).role).toBe('member');

        const promoted = await agent.put(`/api/household/members/${bobId}/role`).send({ role: 'admin' });
        expect(promoted.status).toBe(200);
        expect(promoted.body.members.find(m => m.id === bobId).role).toBe('admin');
      });

      it('lets an admin demote themselves when another admin remains', async () => {
        const agent = await authedAgent();
        const res = await agent.put(`/api/household/members/${userId('alice')}/role`).send({ role: 'member' });
        expect(res.status).toBe(200);
        expect((await agent.get('/api/me')).body.user.role).toBe('member');
      });

      it('returns 409 last_admin when no admin would remain', async () => {
        const agent = await authedAgent();
        makeBobMember();
        const res = await agent.put(`/api/household/members/${userId('alice')}/role`).send({ role: 'member' });
        expect(res.status).toBe(409);
        expect(res.body.error).toBe('last_admin');
        expect(load().users.find(u => u.username === 'alice').role).toBe('admin');
      });

      it('returns 404 for a member of another household', async () => {
        const alice = await authedAgent();
        await otherHouseholdAgent();
        const res = await alice.put(`/api/household/members/${userId('charlie')}/role`).send({ role: 'member' });
        expect(res.status).toBe(404);
        expect(res.body.error).toBe('not_found');
        expect(load().users.find(u => u.username === 'charlie').role).toBe('admin');
      });

      it('returns 400 for an invalid role', async () => {
        const agent = await authedAgent();
        const res = await agent.put(`/api/household/members/${userId('bob')}/role`).send({ role: 'owner' });
        expect(res.status).toBe(400);
        expect(res.body.error).toBe('invalid_role');
      });

      it('rejects a non-admin with 403', async () => {
        await authedAgent();
        makeBobMember();
        const bob = await partnerAgent();
        const res = await bob.put(`/api/household/members/${userId('bob')}/role`).send({ role: 'admin' });
        expect(res.status).toBe(403);
        expect(res.body.error).toBe('not_admin');
      });
    });

    describe('POST /api/me/intros', () => {
      it('requires auth', async () => {
        const res = await request(app).post('/api/me/intros').send({ section: 'dashboard' });
        expect(res.status).toBe(401);
      });

      it('adds a section once (idempotent)', async () => {
        const agent = await authedAgent();
        const first = await agent.post('/api/me/intros').send({ section: 'calendar' });
        expect(first.status).toBe(200);
        expect(first.body.seenIntros).toEqual(['calendar']);
        const again = await agent.post('/api/me/intros').send({ section: 'calendar' });
        expect(again.body.seenIntros).toEqual(['calendar']);
        const other = await agent.post('/api/me/intros').send({ section: 'dashboard' });
        expect(other.body.seenIntros).toEqual(['calendar', 'dashboard']);
        expect((await agent.get('/api/me')).body.user.seenIntros).toEqual(['calendar', 'dashboard']);
      });

      it('only affects the current user', async () => {
        const agent = await authedAgent();
        await agent.post('/api/me/intros').send({ section: 'stats' });
        expect(load().users.find(u => u.username === 'bob').seenIntros).toEqual([]);
      });

      it('rejects an unknown section with 400', async () => {
        const agent = await authedAgent();
        const res = await agent.post('/api/me/intros').send({ section: 'bogus' });
        expect(res.status).toBe(400);
        expect(res.body.error).toBe('invalid_section');
      });
    });
  });
});
