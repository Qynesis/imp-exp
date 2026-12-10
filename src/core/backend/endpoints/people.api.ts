/**
 * Employees, attendance, leave, written reports and "my work".
 *
 *   GET /employees · GET /attendance · GET /leave · GET /work-reports · GET /my-work
 */
import { api, listTags } from '../api'
import type { Attendance, Employee, EmployeeListParams, LeaveRequest, ListParams, MyWork, Paged, WorkReport } from '../business.types'
import type { ISODate } from '../types'

export const peopleApi = api.injectEndpoints({
  endpoints: (b) => ({
    getEmployees: b.query<Paged<Employee>, EmployeeListParams | void>({
      query: (params) => ({ url: 'employees', params: params ?? undefined }),
      providesTags: (r) => listTags('Employee', r?.items),
    }),
    /** `date` gives the day board (who is in, late, away); `month` ('2026-11') the month's rows. */
    getAttendance: b.query<Attendance, { date?: ISODate; month?: string; employeeId?: string }>({
      query: (params) => ({ url: 'attendance', params }),
      providesTags: [{ type: 'Attendance', id: 'LIST' }],
    }),
    getLeave: b.query<Paged<LeaveRequest>, ListParams & { pending?: boolean; employeeId?: string } | void>({
      query: (params) => ({ url: 'leave', params: params ?? undefined }),
      providesTags: (r) => listTags('Leave', r?.items),
    }),
    getWorkReports: b.query<Paged<WorkReport>, ListParams & { mine?: boolean; status?: string } | void>({
      query: (params) => ({ url: 'work-reports', params: params ?? undefined }),
      providesTags: (r) => listTags('WorkReport', r?.items),
    }),
    getMyWork: b.query<MyWork, void>({
      query: () => 'my-work',
      providesTags: [{ type: 'Attendance', id: 'LIST' }, { type: 'Leave', id: 'LIST' }, { type: 'WorkReport', id: 'LIST' }],
    }),
  }),
})

export const { useGetEmployeesQuery, useGetAttendanceQuery, useGetLeaveQuery, useGetWorkReportsQuery, useGetMyWorkQuery } = peopleApi
