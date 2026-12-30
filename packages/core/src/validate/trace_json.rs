use super::json_array::{Item, JsonArray};
use std::path::PathBuf;

use serde::{Deserialize, Serialize};

pub const TRACE_JSON_FILENAME: &str = "trace.json";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
#[allow(dead_code)]
pub enum EventName {
    // Metadata events
    TracingStartedInBrowser,
    #[serde(rename = "process_name")]
    ProcessName,
    #[serde(rename = "thread_name")]
    ThreadName,

    // Parse phase events
    CreateSourceFile,
    ParseJsonSourceFileConfigFileContent,

    // Program phase events
    CreateProgram,
    FindSourceFile,
    ProcessRootFiles,
    ProcessTypeReferenceDirective,
    ProcessTypeReferences,
    ResolveLibrary,
    ResolveModuleNamesWorker,
    ResolveTypeReferenceDirectiveNamesWorker,

    // Bind phase events
    BindSourceFile,
    BindSourceFiles,

    // Check phase events
    CheckExpression,
    CheckSourceFile,
    CheckSourceFiles,
    CheckVariableDeclaration,
    CheckDeferredNode,

    // CheckTypes phase events
    CheckTypeParameterDeferred,
    GetVariancesWorker,
    StructuredTypeRelatedTo,

    // CheckTypes depth limit events
    #[serde(rename = "checkCrossProductUnion_DepthLimit")]
    CheckCrossProductUnionDepthLimit,
    #[serde(rename = "checkTypeRelatedTo_DepthLimit")]
    CheckTypeRelatedToDepthLimit,
    #[serde(rename = "getTypeAtFlowNode_DepthLimit")]
    GetTypeAtFlowNodeDepthLimit,
    #[serde(rename = "instantiateType_DepthLimit")]
    InstantiateTypeDepthLimit,
    #[serde(rename = "recursiveTypeRelatedTo_DepthLimit")]
    RecursiveTypeRelatedToDepthLimit,
    #[serde(rename = "removeSubtypes_DepthLimit")]
    RemoveSubtypesDepthLimit,
    #[serde(rename = "traceUnionsOrIntersectionsTooLarge_DepthLimit")]
    TraceUnionsOrIntersectionsTooLargeDepthLimit,
    #[serde(rename = "typeRelatedToDiscriminatedType_DepthLimit")]
    TypeRelatedToDiscriminatedTypeDepthLimit,

    // Emit phase events
    Emit,
    EmitBuildInfo,
    EmitDeclarationFileOrBundle,
    EmitJsFileOrBundle,
    EmitPrint,
    TransformNodes,
}

// Common event structures
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EventCommon {
    pub pid: u64,
    pub tid: u64,
    pub ts: f64,
}

// Phase types
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub enum EventPhase {
    #[serde(rename = "B")]
    Begin,
    #[serde(rename = "E")]
    End,
    #[serde(rename = "X")]
    Complete,
    #[serde(rename = "M")]
    Metadata,
    #[serde(rename = "I")]
    Instant,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub enum InstantScope {
    #[serde(rename = "g")]
    Global,
}

// Metadata Events
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessNameArgs {
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThreadNameArgs {
    pub name: String,
}

// Parse Events
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PathArgs {
    pub path: String,
}

// Program Events
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfigFilePathArgs {
    pub config_file_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FindSourceFileArgs {
    pub file_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CountArgs {
    pub count: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessTypeReferenceDirectiveArgs {
    pub directive: String,
    pub has_resolved: bool,
    pub ref_kind: u64,
    /// the file with the reference, if it's not an automatic one
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ref_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolveFromArgs {
    pub resolve_from: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContainingFileNameArgs {
    pub containing_file_name: String,
}

// Check Events
// There are several checkers working in parallel, each with types of its own. That's what the `checker_id` is for.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckSourceFileArgs {
    pub checker_id: u64,
    pub path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckNodeArgs {
    pub checker_id: u64,
    pub kind: u64,
    pub pos: u64,
    pub end: u64,
    pub path: String,
}

// CheckTypes Events
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckTypeParameterDeferredArgs {
    pub checker_id: u64,
    pub parent: i64,
    pub id: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GetVariancesWorkerArgs {
    pub checker_id: u64,
    pub arity: u64,
    pub id: i64,
    /// not in the begin event, since that's before they're known
    #[serde(skip_serializing_if = "Option::is_none")]
    pub variances: Option<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StructuredTypeRelatedToArgs {
    pub checker_id: u64,
    pub source_id: i64,
    pub target_id: i64,
}

// CheckTypes Depth Limit Events
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckCrossProductUnionDepthLimitArgs {
    pub checker_id: u64,
    pub size: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckTypeRelatedToDepthLimitArgs {
    pub checker_id: u64,
    pub source_id: i64,
    pub target_id: i64,
    pub depth: u64,
    pub target_depth: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GetTypeAtFlowNodeDepthLimitArgs {
    pub checker_id: u64,
    pub depth: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstantiateTypeDepthLimitArgs {
    pub checker_id: u64,
    pub type_id: i64,
    pub instantiation_depth: i64,
    pub instantiation_count: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecursiveTypeRelatedToDepthLimitArgs {
    pub checker_id: u64,
    pub source_id: i64,
    pub target_id: i64,
    pub depth: u64,
    pub target_depth: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoveSubtypesDepthLimitArgs {
    pub checker_id: u64,
    pub estimated_count: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TraceUnionsOrIntersectionsTooLargeDepthLimitArgs {
    pub checker_id: u64,
    pub source_id: i64,
    pub source_size: u64,
    pub target_id: i64,
    pub target_size: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TypeRelatedToDiscriminatedTypeDepthLimitArgs {
    pub checker_id: u64,
    pub source_id: i64,
    pub target_id: i64,
    pub num_combinations: u64,
}

// Emit Events
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EmitDeclarationFileOrBundleArgs {
    pub declaration_file_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EmitJsFileOrBundleArgs {
    pub js_file_path: String,
}

// Discriminated union for all trace events
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "name")]
pub enum TraceEvent {
    TracingStartedInBrowser {
        #[serde(flatten)]
        common: EventCommon,
        cat: String,
        ph: EventPhase,
    },
    #[serde(rename = "process_name")]
    ProcessName {
        #[serde(flatten)]
        common: EventCommon,
        cat: String,
        ph: EventPhase,
        args: ProcessNameArgs,
    },
    #[serde(rename = "thread_name")]
    ThreadName {
        #[serde(flatten)]
        common: EventCommon,
        cat: String,
        ph: EventPhase,
        args: ThreadNameArgs,
    },
    #[serde(rename = "createSourceFile")]
    CreateSourceFile {
        #[serde(flatten)]
        common: EventCommon,
        cat: String,
        ph: EventPhase,
        args: PathArgs,
    },
    #[serde(rename = "parseJsonSourceFileConfigFileContent")]
    ParseJsonSourceFileConfigFileContent {
        #[serde(flatten)]
        common: EventCommon,
        cat: String,
        ph: EventPhase,
        dur: f64,
        args: PathArgs,
    },
    #[serde(rename = "createProgram")]
    CreateProgram {
        #[serde(flatten)]
        common: EventCommon,
        cat: String,
        ph: EventPhase,
        args: ConfigFilePathArgs,
    },
    #[serde(rename = "findSourceFile")]
    FindSourceFile {
        #[serde(flatten)]
        common: EventCommon,
        cat: String,
        ph: EventPhase,
        dur: f64,
        args: FindSourceFileArgs,
    },
    #[serde(rename = "processRootFiles")]
    ProcessRootFiles {
        #[serde(flatten)]
        common: EventCommon,
        cat: String,
        ph: EventPhase,
        dur: f64,
        args: CountArgs,
    },
    #[serde(rename = "processTypeReferenceDirective")]
    ProcessTypeReferenceDirective {
        #[serde(flatten)]
        common: EventCommon,
        cat: String,
        ph: EventPhase,
        dur: f64,
        args: ProcessTypeReferenceDirectiveArgs,
    },
    #[serde(rename = "processTypeReferences")]
    ProcessTypeReferences {
        #[serde(flatten)]
        common: EventCommon,
        cat: String,
        ph: EventPhase,
        dur: f64,
    },
    #[serde(rename = "resolveLibrary")]
    ResolveLibrary {
        #[serde(flatten)]
        common: EventCommon,
        cat: String,
        ph: EventPhase,
        dur: f64,
        args: ResolveFromArgs,
    },
    #[serde(rename = "resolveModuleNamesWorker")]
    ResolveModuleNamesWorker {
        #[serde(flatten)]
        common: EventCommon,
        cat: String,
        ph: EventPhase,
        dur: f64,
        args: ContainingFileNameArgs,
    },
    #[serde(rename = "resolveTypeReferenceDirectiveNamesWorker")]
    ResolveTypeReferenceDirectiveNamesWorker {
        #[serde(flatten)]
        common: EventCommon,
        cat: String,
        ph: EventPhase,
        dur: f64,
        args: ContainingFileNameArgs,
    },
    #[serde(rename = "bindSourceFile")]
    BindSourceFile {
        #[serde(flatten)]
        common: EventCommon,
        cat: String,
        ph: EventPhase,
        args: PathArgs,
    },
    #[serde(rename = "bindSourceFiles")]
    BindSourceFiles {
        #[serde(flatten)]
        common: EventCommon,
        cat: String,
        ph: EventPhase,
    },
    #[serde(rename = "checkExpression")]
    CheckExpression {
        #[serde(flatten)]
        common: EventCommon,
        cat: String,
        ph: EventPhase,
        dur: f64,
        args: CheckNodeArgs,
    },
    #[serde(rename = "checkSourceFile")]
    CheckSourceFile {
        #[serde(flatten)]
        common: EventCommon,
        cat: String,
        ph: EventPhase,
        args: CheckSourceFileArgs,
    },
    #[serde(rename = "checkSourceFiles")]
    CheckSourceFiles {
        #[serde(flatten)]
        common: EventCommon,
        cat: String,
        ph: EventPhase,
    },
    #[serde(rename = "checkVariableDeclaration")]
    CheckVariableDeclaration {
        #[serde(flatten)]
        common: EventCommon,
        cat: String,
        ph: EventPhase,
        dur: f64,
        args: CheckNodeArgs,
    },
    #[serde(rename = "checkDeferredNode")]
    CheckDeferredNode {
        #[serde(flatten)]
        common: EventCommon,
        cat: String,
        ph: EventPhase,
        dur: f64,
        args: CheckNodeArgs,
    },
    #[serde(rename = "checkTypeParameterDeferred")]
    CheckTypeParameterDeferred {
        #[serde(flatten)]
        common: EventCommon,
        cat: String,
        ph: EventPhase,
        dur: f64,
        args: CheckTypeParameterDeferredArgs,
    },
    #[serde(rename = "getVariancesWorker")]
    GetVariancesWorker {
        #[serde(flatten)]
        common: EventCommon,
        cat: String,
        ph: EventPhase,
        args: GetVariancesWorkerArgs,
    },
    #[serde(rename = "structuredTypeRelatedTo")]
    StructuredTypeRelatedTo {
        #[serde(flatten)]
        common: EventCommon,
        cat: String,
        ph: EventPhase,
        dur: f64,
        args: StructuredTypeRelatedToArgs,
    },
    #[serde(rename = "checkCrossProductUnion_DepthLimit")]
    CheckCrossProductUnionDepthLimit {
        #[serde(flatten)]
        common: EventCommon,
        cat: String,
        ph: EventPhase,
        s: InstantScope,
        args: CheckCrossProductUnionDepthLimitArgs,
    },
    #[serde(rename = "checkTypeRelatedTo_DepthLimit")]
    CheckTypeRelatedToDepthLimit {
        #[serde(flatten)]
        common: EventCommon,
        cat: String,
        ph: EventPhase,
        s: InstantScope,
        args: CheckTypeRelatedToDepthLimitArgs,
    },
    #[serde(rename = "getTypeAtFlowNode_DepthLimit")]
    GetTypeAtFlowNodeDepthLimit {
        #[serde(flatten)]
        common: EventCommon,
        cat: String,
        ph: EventPhase,
        s: InstantScope,
        args: GetTypeAtFlowNodeDepthLimitArgs,
    },
    #[serde(rename = "instantiateType_DepthLimit")]
    InstantiateTypeDepthLimit {
        #[serde(flatten)]
        common: EventCommon,
        cat: String,
        ph: EventPhase,
        s: InstantScope,
        args: InstantiateTypeDepthLimitArgs,
    },
    #[serde(rename = "recursiveTypeRelatedTo_DepthLimit")]
    RecursiveTypeRelatedToDepthLimit {
        #[serde(flatten)]
        common: EventCommon,
        cat: String,
        ph: EventPhase,
        s: InstantScope,
        args: RecursiveTypeRelatedToDepthLimitArgs,
    },
    #[serde(rename = "removeSubtypes_DepthLimit")]
    RemoveSubtypesDepthLimit {
        #[serde(flatten)]
        common: EventCommon,
        cat: String,
        ph: EventPhase,
        s: InstantScope,
        args: RemoveSubtypesDepthLimitArgs,
    },
    #[serde(rename = "traceUnionsOrIntersectionsTooLarge_DepthLimit")]
    TraceUnionsOrIntersectionsTooLargeDepthLimit {
        #[serde(flatten)]
        common: EventCommon,
        cat: String,
        ph: EventPhase,
        s: InstantScope,
        args: TraceUnionsOrIntersectionsTooLargeDepthLimitArgs,
    },
    #[serde(rename = "typeRelatedToDiscriminatedType_DepthLimit")]
    TypeRelatedToDiscriminatedTypeDepthLimit {
        #[serde(flatten)]
        common: EventCommon,
        cat: String,
        ph: EventPhase,
        s: InstantScope,
        args: TypeRelatedToDiscriminatedTypeDepthLimitArgs,
    },
    #[serde(rename = "emit")]
    Emit {
        #[serde(flatten)]
        common: EventCommon,
        cat: String,
        ph: EventPhase,
        /// there's one for the whole program, which doesn't have any, and one for each of the files
        #[serde(skip_serializing_if = "Option::is_none")]
        args: Option<PathArgs>,
    },
    #[serde(rename = "emitBuildInfo")]
    EmitBuildInfo {
        #[serde(flatten)]
        common: EventCommon,
        cat: String,
        ph: EventPhase,
    },
    #[serde(rename = "emitDeclarationFileOrBundle")]
    EmitDeclarationFileOrBundle {
        #[serde(flatten)]
        common: EventCommon,
        cat: String,
        ph: EventPhase,
        args: EmitDeclarationFileOrBundleArgs,
    },
    #[serde(rename = "emitJsFileOrBundle")]
    EmitJsFileOrBundle {
        #[serde(flatten)]
        common: EventCommon,
        cat: String,
        ph: EventPhase,
        args: EmitJsFileOrBundleArgs,
    },
    #[serde(rename = "emitPrint")]
    EmitPrint {
        #[serde(flatten)]
        common: EventCommon,
        cat: String,
        ph: EventPhase,
        args: PathArgs,
    },
    #[serde(rename = "transformNodes")]
    TransformNodes {
        #[serde(flatten)]
        common: EventCommon,
        cat: String,
        ph: EventPhase,
        dur: f64,
        args: PathArgs,
    },
}

impl TraceEvent {
    /// Get the common fields (pid, tid, ts) from any event variant
    pub fn common(&self) -> &EventCommon {
        match self {
            TraceEvent::TracingStartedInBrowser { common, .. } => common,
            TraceEvent::ProcessName { common, .. } => common,
            TraceEvent::ThreadName { common, .. } => common,
            TraceEvent::CreateSourceFile { common, .. } => common,
            TraceEvent::ParseJsonSourceFileConfigFileContent { common, .. } => common,
            TraceEvent::CreateProgram { common, .. } => common,
            TraceEvent::FindSourceFile { common, .. } => common,
            TraceEvent::ProcessRootFiles { common, .. } => common,
            TraceEvent::ProcessTypeReferenceDirective { common, .. } => common,
            TraceEvent::ProcessTypeReferences { common, .. } => common,
            TraceEvent::ResolveLibrary { common, .. } => common,
            TraceEvent::ResolveModuleNamesWorker { common, .. } => common,
            TraceEvent::ResolveTypeReferenceDirectiveNamesWorker { common, .. } => common,
            TraceEvent::BindSourceFile { common, .. } => common,
            TraceEvent::BindSourceFiles { common, .. } => common,
            TraceEvent::CheckExpression { common, .. } => common,
            TraceEvent::CheckSourceFile { common, .. } => common,
            TraceEvent::CheckSourceFiles { common, .. } => common,
            TraceEvent::CheckVariableDeclaration { common, .. } => common,
            TraceEvent::CheckDeferredNode { common, .. } => common,
            TraceEvent::CheckTypeParameterDeferred { common, .. } => common,
            TraceEvent::GetVariancesWorker { common, .. } => common,
            TraceEvent::StructuredTypeRelatedTo { common, .. } => common,
            TraceEvent::CheckCrossProductUnionDepthLimit { common, .. } => common,
            TraceEvent::CheckTypeRelatedToDepthLimit { common, .. } => common,
            TraceEvent::GetTypeAtFlowNodeDepthLimit { common, .. } => common,
            TraceEvent::InstantiateTypeDepthLimit { common, .. } => common,
            TraceEvent::RecursiveTypeRelatedToDepthLimit { common, .. } => common,
            TraceEvent::RemoveSubtypesDepthLimit { common, .. } => common,
            TraceEvent::TraceUnionsOrIntersectionsTooLargeDepthLimit { common, .. } => common,
            TraceEvent::TypeRelatedToDiscriminatedTypeDepthLimit { common, .. } => common,
            TraceEvent::Emit { common, .. } => common,
            TraceEvent::EmitBuildInfo { common, .. } => common,
            TraceEvent::EmitDeclarationFileOrBundle { common, .. } => common,
            TraceEvent::EmitJsFileOrBundle { common, .. } => common,
            TraceEvent::EmitPrint { common, .. } => common,
            TraceEvent::TransformNodes { common, .. } => common,
        }
    }

    /// Get the event name as a string
    pub fn name(&self) -> &'static str {
        match self {
            TraceEvent::TracingStartedInBrowser { .. } => "TracingStartedInBrowser",
            TraceEvent::ProcessName { .. } => "process_name",
            TraceEvent::ThreadName { .. } => "thread_name",
            TraceEvent::CreateSourceFile { .. } => "createSourceFile",
            TraceEvent::ParseJsonSourceFileConfigFileContent { .. } => {
                "parseJsonSourceFileConfigFileContent"
            }
            TraceEvent::CreateProgram { .. } => "createProgram",
            TraceEvent::FindSourceFile { .. } => "findSourceFile",
            TraceEvent::ProcessRootFiles { .. } => "processRootFiles",
            TraceEvent::ProcessTypeReferenceDirective { .. } => "processTypeReferenceDirective",
            TraceEvent::ProcessTypeReferences { .. } => "processTypeReferences",
            TraceEvent::ResolveLibrary { .. } => "resolveLibrary",
            TraceEvent::ResolveModuleNamesWorker { .. } => "resolveModuleNamesWorker",
            TraceEvent::ResolveTypeReferenceDirectiveNamesWorker { .. } => {
                "resolveTypeReferenceDirectiveNamesWorker"
            }
            TraceEvent::BindSourceFile { .. } => "bindSourceFile",
            TraceEvent::BindSourceFiles { .. } => "bindSourceFiles",
            TraceEvent::CheckExpression { .. } => "checkExpression",
            TraceEvent::CheckSourceFile { .. } => "checkSourceFile",
            TraceEvent::CheckSourceFiles { .. } => "checkSourceFiles",
            TraceEvent::CheckVariableDeclaration { .. } => "checkVariableDeclaration",
            TraceEvent::CheckDeferredNode { .. } => "checkDeferredNode",
            TraceEvent::CheckTypeParameterDeferred { .. } => "checkTypeParameterDeferred",
            TraceEvent::GetVariancesWorker { .. } => "getVariancesWorker",
            TraceEvent::StructuredTypeRelatedTo { .. } => "structuredTypeRelatedTo",
            TraceEvent::CheckCrossProductUnionDepthLimit { .. } => {
                "checkCrossProductUnion_DepthLimit"
            }
            TraceEvent::CheckTypeRelatedToDepthLimit { .. } => "checkTypeRelatedTo_DepthLimit",
            TraceEvent::GetTypeAtFlowNodeDepthLimit { .. } => "getTypeAtFlowNode_DepthLimit",
            TraceEvent::InstantiateTypeDepthLimit { .. } => "instantiateType_DepthLimit",
            TraceEvent::RecursiveTypeRelatedToDepthLimit { .. } => {
                "recursiveTypeRelatedTo_DepthLimit"
            }
            TraceEvent::RemoveSubtypesDepthLimit { .. } => "removeSubtypes_DepthLimit",
            TraceEvent::TraceUnionsOrIntersectionsTooLargeDepthLimit { .. } => {
                "traceUnionsOrIntersectionsTooLarge_DepthLimit"
            }
            TraceEvent::TypeRelatedToDiscriminatedTypeDepthLimit { .. } => {
                "typeRelatedToDiscriminatedType_DepthLimit"
            }
            TraceEvent::Emit { .. } => "emit",
            TraceEvent::EmitBuildInfo { .. } => "emitBuildInfo",
            TraceEvent::EmitDeclarationFileOrBundle { .. } => "emitDeclarationFileOrBundle",
            TraceEvent::EmitJsFileOrBundle { .. } => "emitJsFileOrBundle",
            TraceEvent::EmitPrint { .. } => "emitPrint",
            TraceEvent::TransformNodes { .. } => "transformNodes",
        }
    }

    /// Get the category
    pub fn cat(&self) -> &str {
        match self {
            TraceEvent::TracingStartedInBrowser { cat, .. } => cat,
            TraceEvent::ProcessName { cat, .. } => cat,
            TraceEvent::ThreadName { cat, .. } => cat,
            TraceEvent::CreateSourceFile { cat, .. } => cat,
            TraceEvent::ParseJsonSourceFileConfigFileContent { cat, .. } => cat,
            TraceEvent::CreateProgram { cat, .. } => cat,
            TraceEvent::FindSourceFile { cat, .. } => cat,
            TraceEvent::ProcessRootFiles { cat, .. } => cat,
            TraceEvent::ProcessTypeReferenceDirective { cat, .. } => cat,
            TraceEvent::ProcessTypeReferences { cat, .. } => cat,
            TraceEvent::ResolveLibrary { cat, .. } => cat,
            TraceEvent::ResolveModuleNamesWorker { cat, .. } => cat,
            TraceEvent::ResolveTypeReferenceDirectiveNamesWorker { cat, .. } => cat,
            TraceEvent::BindSourceFile { cat, .. } => cat,
            TraceEvent::BindSourceFiles { cat, .. } => cat,
            TraceEvent::CheckExpression { cat, .. } => cat,
            TraceEvent::CheckSourceFile { cat, .. } => cat,
            TraceEvent::CheckSourceFiles { cat, .. } => cat,
            TraceEvent::CheckVariableDeclaration { cat, .. } => cat,
            TraceEvent::CheckDeferredNode { cat, .. } => cat,
            TraceEvent::CheckTypeParameterDeferred { cat, .. } => cat,
            TraceEvent::GetVariancesWorker { cat, .. } => cat,
            TraceEvent::StructuredTypeRelatedTo { cat, .. } => cat,
            TraceEvent::CheckCrossProductUnionDepthLimit { cat, .. } => cat,
            TraceEvent::CheckTypeRelatedToDepthLimit { cat, .. } => cat,
            TraceEvent::GetTypeAtFlowNodeDepthLimit { cat, .. } => cat,
            TraceEvent::InstantiateTypeDepthLimit { cat, .. } => cat,
            TraceEvent::RecursiveTypeRelatedToDepthLimit { cat, .. } => cat,
            TraceEvent::RemoveSubtypesDepthLimit { cat, .. } => cat,
            TraceEvent::TraceUnionsOrIntersectionsTooLargeDepthLimit { cat, .. } => cat,
            TraceEvent::TypeRelatedToDiscriminatedTypeDepthLimit { cat, .. } => cat,
            TraceEvent::Emit { cat, .. } => cat,
            TraceEvent::EmitBuildInfo { cat, .. } => cat,
            TraceEvent::EmitDeclarationFileOrBundle { cat, .. } => cat,
            TraceEvent::EmitJsFileOrBundle { cat, .. } => cat,
            TraceEvent::EmitPrint { cat, .. } => cat,
            TraceEvent::TransformNodes { cat, .. } => cat,
        }
    }

    /// Get the phase
    pub fn ph(&self) -> &EventPhase {
        match self {
            TraceEvent::TracingStartedInBrowser { ph, .. } => ph,
            TraceEvent::ProcessName { ph, .. } => ph,
            TraceEvent::ThreadName { ph, .. } => ph,
            TraceEvent::CreateSourceFile { ph, .. } => ph,
            TraceEvent::ParseJsonSourceFileConfigFileContent { ph, .. } => ph,
            TraceEvent::CreateProgram { ph, .. } => ph,
            TraceEvent::FindSourceFile { ph, .. } => ph,
            TraceEvent::ProcessRootFiles { ph, .. } => ph,
            TraceEvent::ProcessTypeReferenceDirective { ph, .. } => ph,
            TraceEvent::ProcessTypeReferences { ph, .. } => ph,
            TraceEvent::ResolveLibrary { ph, .. } => ph,
            TraceEvent::ResolveModuleNamesWorker { ph, .. } => ph,
            TraceEvent::ResolveTypeReferenceDirectiveNamesWorker { ph, .. } => ph,
            TraceEvent::BindSourceFile { ph, .. } => ph,
            TraceEvent::BindSourceFiles { ph, .. } => ph,
            TraceEvent::CheckExpression { ph, .. } => ph,
            TraceEvent::CheckSourceFile { ph, .. } => ph,
            TraceEvent::CheckSourceFiles { ph, .. } => ph,
            TraceEvent::CheckVariableDeclaration { ph, .. } => ph,
            TraceEvent::CheckDeferredNode { ph, .. } => ph,
            TraceEvent::CheckTypeParameterDeferred { ph, .. } => ph,
            TraceEvent::GetVariancesWorker { ph, .. } => ph,
            TraceEvent::StructuredTypeRelatedTo { ph, .. } => ph,
            TraceEvent::CheckCrossProductUnionDepthLimit { ph, .. } => ph,
            TraceEvent::CheckTypeRelatedToDepthLimit { ph, .. } => ph,
            TraceEvent::GetTypeAtFlowNodeDepthLimit { ph, .. } => ph,
            TraceEvent::InstantiateTypeDepthLimit { ph, .. } => ph,
            TraceEvent::RecursiveTypeRelatedToDepthLimit { ph, .. } => ph,
            TraceEvent::RemoveSubtypesDepthLimit { ph, .. } => ph,
            TraceEvent::TraceUnionsOrIntersectionsTooLargeDepthLimit { ph, .. } => ph,
            TraceEvent::TypeRelatedToDiscriminatedTypeDepthLimit { ph, .. } => ph,
            TraceEvent::Emit { ph, .. } => ph,
            TraceEvent::EmitBuildInfo { ph, .. } => ph,
            TraceEvent::EmitDeclarationFileOrBundle { ph, .. } => ph,
            TraceEvent::EmitJsFileOrBundle { ph, .. } => ph,
            TraceEvent::EmitPrint { ph, .. } => ph,
            TraceEvent::TransformNodes { ph, .. } => ph,
        }
    }

    /// Get duration if present
    pub fn dur(&self) -> Option<f64> {
        match self {
            TraceEvent::ParseJsonSourceFileConfigFileContent { dur, .. }
            | TraceEvent::FindSourceFile { dur, .. }
            | TraceEvent::ProcessRootFiles { dur, .. }
            | TraceEvent::ProcessTypeReferenceDirective { dur, .. }
            | TraceEvent::ProcessTypeReferences { dur, .. }
            | TraceEvent::ResolveLibrary { dur, .. }
            | TraceEvent::ResolveModuleNamesWorker { dur, .. }
            | TraceEvent::ResolveTypeReferenceDirectiveNamesWorker { dur, .. }
            | TraceEvent::CheckExpression { dur, .. }
            | TraceEvent::CheckVariableDeclaration { dur, .. }
            | TraceEvent::CheckDeferredNode { dur, .. }
            | TraceEvent::CheckTypeParameterDeferred { dur, .. }
            | TraceEvent::StructuredTypeRelatedTo { dur, .. }
            | TraceEvent::TransformNodes { dur, .. } => Some(*dur),
            _ => None,
        }
    }
}

pub fn parse_trace_json(
    path_label: PathBuf,
    reader: impl std::io::Read,
) -> Result<Vec<TraceEvent>, String> {
    let mut events = Vec::new();
    let mut array = JsonArray::new(reader);
    loop {
        let item = array
            .next_item()
            .map_err(|e| format!("Failed to parse {path_label:?}: it {e}"))?;
        match item {
            Item::Object(_, event) => events.push(
                serde_json::from_slice(event)
                    .map_err(|e| format!("trace.json event[{}] error: {e}", events.len()))?,
            ),
            Item::End => return Ok(events),
            Item::CutOff => {
                return Err(format!(
                    "Failed to parse {path_label:?}: it isn't complete, so the compiler probably crashed or was stopped"
                ));
            }
        }
    }
}

pub async fn load_trace_json(path: PathBuf) -> Result<Vec<TraceEvent>, String> {
    tokio::task::spawn_blocking(move || {
        let file = std::fs::File::open(&path)
            .map_err(|e| format!("Failed to open trace.json at {path:?}: {e}"))?;
        parse_trace_json(path, file)
    })
    .await
    .map_err(|e| e.to_string())?
}
