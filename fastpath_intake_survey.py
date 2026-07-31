"""
Founders First FastPath Program - Automated Web Survey & Intake Diagnostic Script
================================================================================
This production-ready Streamlit web application automates the intake, screening,
scoring, and differential program routing for prospective small business founders.

Features:
- 5-Stage Interactive Intake Survey
- Automated 100-Point Match Scoring Algorithm
- Real-Time Disqualification & Conditional Branching
- Instant Board-Ready Qualification Diagnostic Report Generation
- Differential Routing Logic (FastPath vs. Zebra vs. Passport Premium vs. CORE/BUILD)
"""

import streamlit as st
import json
from datetime import datetime

# Page Configuration
st.set_page_config(
    page_title="FastPath Program Intake Diagnostic",
    page_icon="⚡",
    layout="wide",
    initial_sidebar_state="expanded"
)

# Custom Styling
st.markdown("""
    <style>
    .main-header { font-size: 2.2rem; font-weight: 700; color: #1E3A8A; margin-bottom: 0.5rem; }
    .sub-header { font-size: 1.1rem; color: #475569; margin-bottom: 1.5rem; }
    .card { background-color: #F8FAFC; border-radius: 8px; padding: 1.25rem; border: 1px solid #E2E8F0; margin-bottom: 1rem; }
    .badge-pass { background-color: #DCFCE7; color: #166534; padding: 4px 12px; border-radius: 9999px; font-weight: 600; }
    .badge-warn { background-color: #FEF9C3; color: #854D0E; padding: 4px 12px; border-radius: 9999px; font-weight: 600; }
    .badge-fail { background-color: #FEE2E2; color: #991B1B; padding: 4px 12px; border-radius: 9999px; font-weight: 600; }
    </style>
""", unsafe_allow_html=True)

# Title Header
st.markdown('<div class="main-header">⚡ FastPath Entrepreneur Intake & Screening Diagnostic</div>', unsafe_allow_html=True)
st.markdown('<div class="sub-header">Automated Match Scoring, Eligibility Qualification, and Differential Portfolio Routing</div>', unsafe_allow_html=True)

# Sidebar Progress & Info
st.sidebar.image("https://foundersfirstcdc.org/wp-content/uploads/2021/04/ff-logo.png", width=220) if False else None
st.sidebar.title("Program Overview")
st.sidebar.info("""
**FastPath Accelerator Sprint**
- **Price:** $11,550 Client Value / Floor
- **Duration:** 4-5 Weeks (~15 Live Virtual Sessions)
- **Schedule:** Mon/Wed (Kim Davis King & Brandon Shamim) + Fri (SMEs)
- **Capstone:** 2-Day Live Event at Cooley LLP (San Diego)
- **Platform:** FUUUSE Learning Portal
""")

# Initialize Session State
if 'step' not in st.session_state:
    st.session_state.step = 1
if 'answers' not in st.session_state:
    st.session_state.answers = {}

# Progress Bar
progress = (st.session_state.step - 1) / 4
st.progress(progress)

# STEP 1: FIRMOGRAPHICS & ELIGIBILITY
if st.session_state.step == 1:
    st.subheader("Step 1: Baseline Firmographics & Qualification")
    st.caption("Verifying baseline eligibility criteria for FastPath cohort enrollment.")
    
    with st.form("form_step1"):
        col1, col2 = st.columns(2)
        with col1:
            company_name = st.text_input("Company Name *", value=st.session_state.answers.get("company_name", ""))
            founder_name = st.text_input("Founder/CEO Full Name *", value=st.session_state.answers.get("founder_name", ""))
            email = st.text_input("Business Email *", value=st.session_state.answers.get("email", ""))
            phone = st.text_input("Phone Number", value=st.session_state.answers.get("phone", ""))
        
        with col2:
            revenue = st.selectbox(
                "Annual Revenue (Trailing 12 Months) *",
                [
                    "Under $250,000",
                    "$250,000 - $749,999",
                    "$750,000 - $999,999 (High-Growth Flex Band)",
                    "$1,000,000 - $5,000,000 (FastPath Sweet Spot)",
                    "Over $5,000,000"
                ],
                index=3
            )
            
            biz_model = st.selectbox(
                "Primary Business Model *",
                [
                    "B2B Service / Contracting",
                    "B2G Government Service / Contractor",
                    "B2C Recurring Subscription Service",
                    "B2C Transactional / Retail",
                    "Manufacturing / Hardware"
                ]
            )
            
            years_in_biz = st.selectbox(
                "Years of Commercial Traction *",
                ["Less than 1 Year", "1 to 2 Years", "2 to 5 Years", "5+ Years"],
                index=2
            )
            
            team_structure = st.selectbox(
                "Management Team & Leadership Structure *",
                [
                    "Solo Founder (No employees/contractors)",
                    "Founder + Part-Time/Contract Staff",
                    "2+ Equity Leaders + Full-Time W-2/Contract Staff",
                    "Established Executive Team (5+ Managers)"
                ],
                index=2
            )

        submit1 = st.form_submit_button("Continue to Step 2 ➔")
        
        if submit1:
            if not company_name or not founder_name or not email:
                st.error("Please fill in all required contact fields.")
            else:
                st.session_state.answers.update({
                    "company_name": company_name,
                    "founder_name": founder_name,
                    "email": email,
                    "phone": phone,
                    "revenue": revenue,
                    "biz_model": biz_model,
                    "years_in_biz": years_in_biz,
                    "team_structure": team_structure
                })
                st.session_state.step = 2
                st.rerun()

# STEP 2: BOTTLENECKS & NEED IDENTIFICATION
elif st.session_state.step == 2:
    st.subheader("Step 2: Core Growth Bottlenecks & 90-Day Priorities")
    st.caption("Identifying the specific operational and financial tasks required over the next 90 days.")
    
    with st.form("form_step2"):
        primary_goal = st.radio(
            "What is your #1 Priority Bottleneck for the Next 90 Days? *",
            [
                "Capital Raising & Debt Readiness: Need $500K-$2.5M+ non-dilutive credit/loans to cover invoice lag & payroll float.",
                "CFO Financial Statement Modeling: Need to audit P&L/Balance Sheets & build 3-year cash flow projections.",
                "Investor Pitch Deck & Narrative: Need a polished 7-minute presentation deck & 1-page handout for commercial bank VPs.",
                "Internal Team Leadership & Culture: Need delegation frameworks (EDGE-C) & manager accountability.",
                "Basic Bookkeeping Cleanup: Need QuickBooks general ledger cleanup to establish GAAP compliance.",
                "Public Bidding & Insurance: Need surety bonding and commercial liability insurance for county contracts."
            ]
        )
        
        col1, col2 = st.columns(2)
        with col1:
            accounting_status = st.selectbox(
                "Current Accounting & Bookkeeping Setup *",
                [
                    "GAAP-Compliant Professional Accounting (QuickBooks/NetSuite + CPA/CFO)",
                    "Standard Software (QuickBooks/Xero) - Self-Managed",
                    "Incomplete / Co-mingled Funds / Manual Spreadsheets",
                    "No Bookkeeping System in Place"
                ]
            )
            
            capital_need = st.selectbox(
                "Target Capital/Credit Funding Requirement",
                [
                    "No immediate capital needed",
                    "Under $250,000",
                    "$250,000 - $500,000",
                    "$500,000 - $1,500,000",
                    "$1,500,000 - $2,500,000+"
                ],
                index=3
            )
            
        with col2:
            coaching_preference = st.selectbox(
                "Preferred Coaching & Advisory Learning Style *",
                [
                    "Collaborative Peer Cohort + VC/CFO Hot Seats + Live Pitch Presentation",
                    "Private 1:1 Custom Implementation Sprints (Flexible Calendar)",
                    "Self-Paced Digital E-Learning Portal",
                    "Weekly Ongoing Mastermind Community Group"
                ]
            )
            
            capacity_trigger = st.checkbox(
                "Interested in Capacity Allocation & Trigger Hiring Frameworks (e.g., Frederick's 70% Probability Hiring Rule)?",
                value=True
            )

        col_b1, col_b2 = st.columns([1, 5])
        with col_b1:
            back2 = st.form_submit_button("⬅ Back")
        with col_b2:
            submit2 = st.form_submit_button("Continue to Step 3 ➔")
            
        if back2:
            st.session_state.step = 1
            st.rerun()
        if submit2:
            st.session_state.answers.update({
                "primary_goal": primary_goal,
                "accounting_status": accounting_status,
                "capital_need": capital_need,
                "coaching_preference": coaching_preference,
                "capacity_trigger": capacity_trigger
            })
            st.session_state.step = 3
            st.rerun()

# STEP 3: PROGRAM COMMITMENT & SCHEDULE
elif st.session_state.step == 3:
    st.subheader("Step 3: Program Format & Calendar Availability")
    st.caption("Confirming attendance for virtual sessions and the live San Diego capstone event.")
    
    with st.form("form_step3"):
        st.markdown("##### Virtual Instructional Schedule (~15 Sessions Total)")
        st.markdown("""
        - **Mondays & Wednesdays (1-3 hrs max):** Core instructional decks with Kim Davis King & Brandon Shamim.
        - **Fridays (1-3 hrs max):** SME Deep-Dives (Sales, Accounting, HR, Alternative Capital, AI).
        - **Digital LMS:** Active submission of success work on the **FUUUSE learning platform**.
        """)
        
        virtual_commit = st.radio(
            "Can you commit to attending these live virtual Zoom blocks over the 5-week program? *",
            [
                "Yes - 100% committed to attending live virtual sessions",
                "Partial - Can attend 80%+ live and watch recordings",
                "No - Irregular schedule; require flexible client-scheduled 1:1 sessions"
            ]
        )
        
        st.markdown("---")
        st.markdown("##### San Diego Live Capstone & Pitch Event (Cooley LLP)")
        st.markdown("""
        - **Perks Included:** Up to $400 flight reimbursement + paid 2-night hotel stay at Hilton La Jolla Torrey Pines.
        - **Event Highlights:** Rehearsals, Fireside Chat, Executive Dinner at Seasons 52, and formal 7-min pitch + 5-min Q&A before commercial bank VPs (Chase, Torrey Pines Bank).
        """)
        
        capstone_commit = st.radio(
            "Are you committed to traveling to San Diego for the 2-day live Capstone Event? *",
            [
                "Yes - 100% committed to attending in San Diego",
                "Uncertain - Depends on calendar/funding",
                "No - Cannot travel to San Diego"
            ]
        )
        
        col_b1, col_b2 = st.columns([1, 5])
        with col_b1:
            back3 = st.form_submit_button("⬅ Back")
        with col_b2:
            submit3 = st.form_submit_button("Continue to Step 4 ➔")
            
        if back3:
            st.session_state.step = 2
            st.rerun()
        if submit3:
            st.session_state.answers.update({
                "virtual_commit": virtual_commit,
                "capstone_commit": capstone_commit
            })
            st.session_state.step = 4
            st.rerun()

# STEP 4: REVIEW & SUBMIT
elif st.session_state.step == 4:
    st.subheader("Step 4: Review Your Intake Responses")
    st.caption("Review your firmographic details and goals before generating your match score.")
    
    ans = st.session_state.answers
    
    st.markdown(f"""
    <div class="card">
    <h4>Company Summary</h4>
    <p><b>Company:</b> {ans.get('company_name')} | <b>Founder:</b> {ans.get('founder_name')} ({ans.get('email')})</p>
    <p><b>Revenue Tier:</b> {ans.get('revenue')} | <b>Traction:</b> {ans.get('years_in_biz')}</p>
    <p><b>Business Model:</b> {ans.get('biz_model')} | <b>Leadership:</b> {ans.get('team_structure')}</p>
    <hr>
    <h4>Growth Priorities & Format</h4>
    <p><b>Primary Goal:</b> {ans.get('primary_goal')}</p>
    <p><b>Accounting Baseline:</b> {ans.get('accounting_status')}</p>
    <p><b>Virtual Schedule Commitment:</b> {ans.get('virtual_commit')}</p>
    <p><b>San Diego Capstone Commitment:</b> {ans.get('capstone_commit')}</p>
    </div>
    """, unsafe_allow_html=True)
    
    col_b1, col_b2 = st.columns([1, 5])
    with col_b1:
        if st.button("⬅ Edit Responses"):
            st.session_state.step = 3
            st.rerun()
    with col_b2:
        if st.button("Generate Diagnostic Match & Routing Report ➔", type="primary"):
            st.session_state.step = 5
            st.rerun()

# STEP 5: AUTOMATED MATCH SCORING & ROUTING REPORT
elif st.session_state.step == 5:
    ans = st.session_state.answers
    
    # Calculate 100-Point Match Score
    score_goal = 0
    score_stage = 0
    score_style = 0
    score_industry = 0
    score_schedule = 0
    disqualified = False
    disqualify_reasons = []
    
    # Goal Fit (30 pts)
    if "Capital Raising" in ans.get("primary_goal", "") or "CFO Financial" in ans.get("primary_goal", "") or "Investor Pitch" in ans.get("primary_goal", ""):
        score_goal = 30
    elif "Internal Team Leadership" in ans.get("primary_goal", ""):
        score_goal = 15
    else:
        score_goal = 5
        
    # Stage Fit (20 pts)
    rev = ans.get("revenue", "")
    if "$1,000,000" in rev or "Over $5,000,000" in rev:
        score_stage = 20
    elif "$750,000" in rev:
        score_stage = 16  # Flex band
    elif "$250,000" in rev:
        score_stage = 8
    else:
        score_stage = 0
        
    # Style Fit (20 pts)
    if "Collaborative Peer Cohort" in ans.get("coaching_preference", ""):
        score_style = 20
    elif "Private 1:1" in ans.get("coaching_preference", ""):
        score_style = 10
    else:
        score_style = 5
        
    # Industry Fit (15 pts)
    bm = ans.get("biz_model", "")
    if "B2B Service" in bm or "B2G Government" in bm:
        score_industry = 15
    elif "B2C Recurring" in bm:
        score_industry = 10
    else:
        score_industry = 2
        
    # Schedule Fit (15 pts)
    vc = ans.get("virtual_commit", "")
    cc = ans.get("capstone_commit", "")
    if "100% committed" in vc and "100% committed" in cc:
        score_schedule = 15
    elif "80%+" in vc and "100% committed" in cc:
        score_schedule = 12
    else:
        score_schedule = 4
        
    # Disqualification Checks
    if "Solo Founder" in ans.get("team_structure", ""):
        disqualified = True
        disqualify_reasons.append("Solo Founder (FastPath requires an established team of 2+).")
        
    if "Less than 1 Year" in ans.get("years_in_biz", ""):
        disqualified = True
        disqualify_reasons.append("Under 1 Year Traction (FastPath requires 2+ years of documented market history).")
        
    total_score = score_goal + score_stage + score_style + score_industry + score_schedule
    
    st.subheader("FastPath Qualification & Portfolio Routing Report")
    st.caption(f"Generated on {datetime.now().strftime('%B %d, %Y at %I:%M %p')}")
    
    # Header Banner
    col_s1, col_s2, col_s3 = st.columns([2, 2, 3])
    with col_s1:
        st.metric("Total Match Score", f"{total_score} / 100 Points")
    with col_s2:
        if disqualified or total_score < 70:
            st.markdown('### Match Status: <span class="badge-fail">NON-FIT / REROUTE</span>', unsafe_allow_html=True)
        elif total_score >= 85:
            st.markdown('### Match Status: <span class="badge-pass">HIGH CONFIDENCE FIT</span>', unsafe_allow_html=True)
        else:
            st.markdown('### Match Status: <span class="badge-warn">MODERATE MATCH</span>', unsafe_allow_html=True)
            
    with col_s3:
        st.write(f"**Applicant:** {ans.get('company_name')} ({ans.get('founder_name')})")
        st.write(f"**Revenue Tier:** {ans.get('revenue')}")
        
    st.markdown("---")
    
    # Score Breakdown
    st.markdown("#### Score Breakdown Vector Analysis")
    col_m1, col_m2, col_m3, col_m4, col_m5 = st.columns(5)
    col_m1.metric("Goal Alignment", f"{score_goal}/30")
    col_m2.metric("Stage & Scale", f"{score_stage}/20")
    col_m3.metric("Coaching Style", f"{score_style}/20")
    col_m4.metric("Industry Fit", f"{score_industry}/15")
    col_m5.metric("Schedule Fit", f"{score_schedule}/15")
    
    st.markdown("---")
    
    # Program Routing Decision
    st.markdown("#### Program Routing & Recommended Next Action")
    
    if disqualified:
        st.error(f"**Disqualification Flagged:** {', '.join(disqualify_reasons)}")
        
    if total_score >= 85 and not disqualified:
        st.success("""
        ### ✅ ENROLLMENT DIRECTIVE: FASTPATH ACCELERATOR
        **Recommendation:** Proceed with immediate FastPath enrollment assignment for upcoming cohort.
        - **Match Rationale:** The founder meets the $1M+ B2B contract revenue criteria, has an established management team, requires capital/debt readiness ($500K-$2.5M+), and can commit to live virtual sessions + the San Diego Cooley LLP Capstone.
        - **Action Item:** Issue $11,550 FastPath Agreement, assign Executive Coach (Kim Davis King / Brandon Shamim), send FUUUSE LMS credentials, and provision 12-month Budgeto license.
        """)
    elif "Internal Team Leadership" in ans.get("primary_goal", ""):
        st.warning("""
        ### 🔄 PORTFOLIO REROUTE: ZEBRA LEADERSHIP ACADEMY
        **Recommendation:** Reroute applicant to the Zebra Leadership Academy.
        - **Match Rationale:** While the company meets the $1M+ scale threshold, their burning bottleneck is strictly internal people management, team culture, and delegation frameworks (EDGE-C model), rather than raising debt/equity capital or financial modeling.
        - **Action Item:** Present Zebra Leadership Academy curriculum ($5,750 price / 12-week bi-weekly masterclass format).
        """)
    elif "Private 1:1" in ans.get("coaching_preference", "") or "Irregular schedule" in ans.get("virtual_commit", ""):
        st.warning("""
        ### 🔄 PORTFOLIO REROUTE: PASSPORT PREMIUM
        **Recommendation:** Reroute applicant to Passport Premium.
        - **Match Rationale:** The founder requires flexible, client-scheduled 1:1 advisory sprints or custom asset builds (Sales Funnel, KPI Scorecard) rather than a fixed-schedule cohort environment.
        - **Action Item:** Present Passport Premium 90-day private advisory framework ($3,500 price / 7 total hours dedicated 1:1 coaching).
        """)
    elif "Under $250,000" in ans.get("revenue", "") or "Basic Bookkeeping" in ans.get("primary_goal", "") or "Public Bidding" in ans.get("primary_goal", ""):
        st.info("""
        ### 🔄 PORTFOLIO REROUTE: COSD CORE / BUILD PROGRAM
        **Recommendation:** Reroute applicant to CORE or BUILD program.
        - **Match Rationale:** The business requires baseline operational stabilization, up to 100 hours of basic bookkeeping cleanup, or public contract insurance/surety bonding.
        - **Action Item:** Enroll in grant-funded CORE/BUILD program ($0 cost to business).
        """)
    else:
        st.info("""
        ### 🔄 PORTFOLIO REROUTE: PASSPORT ONDEMAND / MYBOSS
        **Recommendation:** Reroute applicant to Passport OnDemand or MyBoss.
        - **Action Item:** Offer self-paced digital portal ($500) and MyBoss financial health diagnostic ($0).
        """)

    # Export Diagnostic Data
    st.markdown("---")
    st.download_button(
        label="📥 Download Diagnostic JSON Record",
        data=json.dumps({"answers": ans, "score": total_score, "disqualified": disqualified}, indent=2),
        file_name=f"fastpath_intake_{ans.get('company_name', 'applicant').lower().replace(' ', '_')}.json",
        mime="application/json"
    )

    if st.button("🔄 Start New Assessment"):
        st.session_state.step = 1
        st.session_state.answers = {}
        st.rerun()
