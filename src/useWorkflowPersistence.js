import { normalizeProjectCanvases } from "./projectCanvases.js";
import React from "react";
import { systemApi, workflowApi } from "./api/newtApi.js";
import {
  buildWorkflowDocument,
  ensureWritableWorkflowHandle,
  workflowDisplayPath,
  workflowFileNameForProject,
  writeWorkflowFileHandle
} from "./workflowFiles.js";
import { lastPackageParentPath, rememberOpenedWorkflowPath, rememberPackageParentPath, workflowPickerDefaultPath } from "./workflowPreferences.js";
import { appendWorkflowRequestContextToForm, createWorkflowSessionId, currentWorkflowDisplayPath, selectedWorkflowProjectName, workflowRequestContextForState } from "./workflowSession.js";
import { createNodeId, remapImportedGraph, workflowStateFingerprint } from "./workflowState.js";
import { shouldAutosaveWorkflow, workflowAutosaveIntervalMs } from "./workflowAutosave.js";

export function useWorkflowPersistence({
  savedDraft,
  nodes,
  edges,
  groups,
  viewport,
  canvases, activeCanvasId, setCanvases, setActiveCanvasId, importAsCanvases,
  projectId,
  projectName,
  savedProjectName,
  projectPackagePath,
  workflowFilePath,
  setNodes,
  setEdges,
  setGroups,
  setViewport,
  setProjectId,
  setProjectName,
  setSavedProjectName,
  setProjectPackagePath,
  setWorkflowFilePath,
  setSelectedNodeIds,
  setSelectedEdgeId,
  setProjectMenuOpen,
  setFileMenuOpen,
  newProjectNodes = [],
  newProjectEdges = [],
  newProjectGroups = [],
  newProjectViewport = { x: 0, y: 0, scale: 1 },
  normalizeEditorGraph,
  dedupeEdges,
  pushUndoSnapshot,
  clearUndoStack,
  importOffsetForNodes,
  prepareNodesForSave,
  onStatusChange
}) {
  const workflowFileInputRef = React.useRef(null);
  const localWorkflowHandleRef = React.useRef(null);
  const unsavedPromptResolverRef = React.useRef(null);
  const saveInFlightRef = React.useRef(null);
  const autosaveInFlightRef = React.useRef(null);
  const autosaveStateRef = React.useRef(null);
  const lastAutosavedFingerprintRef = React.useRef("");
  const [cleanWorkflowFingerprint, setCleanWorkflowFingerprint] = React.useState(() => workflowStateFingerprint(savedDraft));
  const [projects, setProjects] = React.useState([]);
  const [localWorkflowFileName, setLocalWorkflowFileName] = React.useState("");
  const [saveStatus, setSaveStatus] = React.useState("");
  const [savePickerNotice, setSavePickerNotice] = React.useState("");
  const savePickerInFlightRef = React.useRef(false);
  const [unsavedPrompt, setUnsavedPrompt] = React.useState(null);

  const selectedProjectName = selectedWorkflowProjectName(projects, projectId);
  const currentWorkflowFingerprint = React.useMemo(
    () => workflowStateFingerprint({ nodes, edges, groups, canvases, projectName, projectPackagePath }),
    [nodes, edges, groups, canvases, projectName, projectPackagePath]
  );
  const hasUnsavedChanges = currentWorkflowFingerprint !== cleanWorkflowFingerprint;
  const currentWorkflowPath = React.useMemo(
    () => currentWorkflowDisplayPath({ workflowFilePath, projectPackagePath, localWorkflowFileName, savedProjectName, projectName }),
    [workflowFilePath, projectPackagePath, localWorkflowFileName, savedProjectName, projectName]
  );

  React.useEffect(() => {
    autosaveStateRef.current = {
      projectId,
      projectName,
      savedProjectName,
      projectPackagePath,
      workflowFilePath,
      nodes,
      edges,
      groups,
      canvases, activeCanvasId,
      viewport,
      currentFingerprint: currentWorkflowFingerprint,
      cleanFingerprint: cleanWorkflowFingerprint
    };
  }, [projectId, projectName, savedProjectName, projectPackagePath, workflowFilePath, nodes, edges, groups, viewport, canvases, activeCanvasId, currentWorkflowFingerprint, cleanWorkflowFingerprint]);

  React.useEffect(() => {
    lastAutosavedFingerprintRef.current = "";
    if (!projectId || !projectPackagePath) return undefined;
    const interval = window.setInterval(() => {
      void autosaveCurrentWorkflow();
    }, workflowAutosaveIntervalMs);
    return () => window.clearInterval(interval);
  }, [projectId, projectPackagePath]);

  React.useEffect(() => {
    if (!currentWorkflowPath && !saveStatus) {
      onStatusChange?.("");
      return;
    }

    const isSaving = /^Saving/i.test(saveStatus);
    onStatusChange?.({
      message: saveStatus || "",
      workflowPath: currentWorkflowPath,
      workflowState: currentWorkflowPath ? (isSaving ? "saving" : hasUnsavedChanges ? "unsaved" : "saved") : ""
    });
  }, [onStatusChange, saveStatus, currentWorkflowPath, hasUnsavedChanges]);

  function workflowRequestContext(overrides = {}) {
    return workflowRequestContextForState({ projectId, projectName, savedProjectName, selectedProjectName, projectPackagePath, localWorkflowFileName, workflowFilePath }, overrides);
  }

  function appendWorkflowContextToForm(form, overrides = {}) {
    appendWorkflowRequestContextToForm(form, { projectId, projectName, savedProjectName, selectedProjectName, projectPackagePath, localWorkflowFileName, workflowFilePath }, overrides);
  }

  async function loadProjects() {
    try {
      const projectList = await workflowApi.listSummary();
      setProjects(projectList);
      if (projectId && !savedProjectName) {
        const currentProject = projectList.find((project) => project.id === projectId);
        if (currentProject?.name) setSavedProjectName(currentProject.name);
      }
    } catch (error) {
      setSaveStatus(error.message);
    }
  }

  function projectListKey(project = {}) {
    return [project.id, project.registryFileName, project.fileName].map((value) => String(value || "").trim()).filter(Boolean);
  }

  function projectListItemsMatch(first = {}, second = {}) {
    const firstKeys = projectListKey(first);
    const secondKeys = new Set(projectListKey(second));
    return firstKeys.some((key) => secondKeys.has(key));
  }

  function workflowProjectSummary(project = {}) {
    const graph = project.graph || {};
    const nodes = Array.isArray(graph.nodes) ? graph.nodes : [];
    const edges = Array.isArray(graph.edges) ? graph.edges : [];
    const groups = Array.isArray(graph.groups) ? graph.groups : [];
    const fileName = project.fileName || project.registryFileName || "";

    return {
      id: project.id || fileName,
      name: project.name || "Untitled node project",
      fileName,
      registryFileName: project.registryFileName || fileName,
      filePath: project.filePath || workflowDisplayPath(project),
      createdAt: project.createdAt || "",
      updatedAt: project.updatedAt || "",
      app: project.app || "NewtNode",
      version: project.version || 1,
      packagePath: project.packagePath || project.package?.rootPath || "",
      package: project.package || null,
      graphStats: {
        nodes: nodes.length,
        edges: edges.length,
        groups: groups.length
      },
      file: project.file || { size: 0, mtimeMs: 0 }
    };
  }

  function upsertProject(project) {
    const summary = workflowProjectSummary(project);
    setProjects((current) => [summary, ...current.filter((item) => !projectListItemsMatch(item, summary))]);
  }

  function nodesForSave() {
    return typeof prepareNodesForSave === "function" ? prepareNodesForSave(nodes) : nodes;
  }

  function currentWorkflowDocument({ id = projectId || createNodeId("workflow"), name = projectName, fileName = null, createdAt = null, graphNodes = nodes } = {}) {
    return buildWorkflowDocument({
      id,
      name,
      fileName,
      packagePath: projectPackagePath || "",
      createdAt,
      nodes: graphNodes,
      edges,
      groups,
      canvases, activeCanvasId,
      viewport
    });
  }

  function workflowFileNameFromPath(filePath) {
    return String(filePath || "").trim().split(/[\\/]/).filter(Boolean).pop() || "";
  }

  async function autosaveCurrentWorkflow() {
    const state = autosaveStateRef.current;
    if (!state || autosaveInFlightRef.current) return false;
    if (!shouldAutosaveWorkflow({
      projectId: state.projectId,
      packagePath: state.projectPackagePath,
      currentFingerprint: state.currentFingerprint,
      cleanFingerprint: state.cleanFingerprint,
      lastAutosavedFingerprint: lastAutosavedFingerprintRef.current
    })) return false;

    const saveNodes = typeof prepareNodesForSave === "function" ? prepareNodesForSave(state.nodes) : state.nodes;
    const autosaveFingerprint = workflowStateFingerprint({
      nodes: saveNodes,
      edges: state.edges,
      groups: state.groups,
      canvases: state.canvases, activeCanvasId: state.activeCanvasId,
      projectName: state.projectName,
      projectPackagePath: state.projectPackagePath
    });
    if (autosaveFingerprint === state.cleanFingerprint || autosaveFingerprint === lastAutosavedFingerprintRef.current) return false;

    const workflowFileName = workflowFileNameFromPath(state.workflowFilePath)
      || workflowFileNameForProject(state.savedProjectName || state.projectName);
    const workflow = buildWorkflowDocument({
      id: state.projectId,
      name: state.projectName,
      fileName: workflowFileName,
      packagePath: state.projectPackagePath,
      nodes: saveNodes,
      edges: state.edges,
      groups: state.groups,
      canvases: state.canvases, activeCanvasId: state.activeCanvasId,
      viewport: state.viewport
    });

    autosaveInFlightRef.current = workflowApi.autosave({
      workflowId: state.projectId,
      packagePath: state.projectPackagePath,
      workflowFileName,
      workflow
    });
    try {
      const saved = await autosaveInFlightRef.current;
      lastAutosavedFingerprintRef.current = autosaveFingerprint;
      const savedTime = new Date(saved.savedAt);
      const label = Number.isNaN(savedTime.getTime())
        ? "Autosaved"
        : `Autosaved ${savedTime.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
      setSaveStatus(label);
      return true;
    } catch (error) {
      setSaveStatus(error.message || "Could not autosave workflow.");
      return false;
    } finally {
      autosaveInFlightRef.current = null;
    }
  }

  function isWritableWorkflowJsonPath(filePath) {
    const cleanPath = String(filePath || "").trim();
    if (!/\.json$/i.test(cleanPath)) return false;
    return /^[a-z]:[\\/]/i.test(cleanPath) || cleanPath.startsWith("\\\\") || cleanPath.startsWith("/") || cleanPath.startsWith("\\");
  }

  function markWorkflowClean(overrides = {}) {
    setCleanWorkflowFingerprint(
      workflowStateFingerprint({
        nodes,
        edges,
        groups,
        canvases,
        projectName,
        projectPackagePath,
        ...overrides
      })
    );
  }

  function requestUnsavedWorkflowDecision(actionLabel) {
    if (!hasUnsavedChanges) return Promise.resolve("discard");
    return new Promise((resolve) => {
      unsavedPromptResolverRef.current = resolve;
      setUnsavedPrompt({ actionLabel });
    });
  }

  function resolveUnsavedWorkflowPrompt(decision) {
    const resolver = unsavedPromptResolverRef.current;
    unsavedPromptResolverRef.current = null;
    setUnsavedPrompt(null);
    resolver?.(decision);
  }

  async function guardUnsavedWorkflowChange(actionLabel) {
    if (!hasUnsavedChanges) return true;
    const decision = await requestUnsavedWorkflowDecision(actionLabel);
    if (decision === "cancel") return false;
    if (decision === "save") return saveProject();
    return true;
  }

  async function saveProjectToLocalHandle(handle) {
    const cleanProjectName = String(projectName || "").trim() || "Untitled node project";
    const id = projectId || createNodeId("workflow");
    const saveNodes = nodesForSave();
    const workflow = currentWorkflowDocument({
      id,
      name: cleanProjectName,
      fileName: handle.name || localWorkflowFileName || workflowFileNameForProject(cleanProjectName),
      graphNodes: saveNodes
    });

    if (!(await ensureWritableWorkflowHandle(handle))) {
      throw new Error("Permission to write that workflow file was denied.");
    }

    await writeWorkflowFileHandle(handle, workflow);
    setProjectId(id);
    setProjectName(workflow.name);
    setSavedProjectName(workflow.name);
    setLocalWorkflowFileName(handle.name || workflow.fileName);
    setWorkflowFilePath(workflowDisplayPath(workflow, handle.name || workflow.fileName));
    markWorkflowClean({ nodes: saveNodes, projectName: workflow.name });
    setSaveStatus(`Saved ${workflowDisplayPath(workflow, handle.name || workflow.fileName)}`);
    return true;
  }

  async function saveProjectAsLocalFile() {
    if (savePickerInFlightRef.current) return false;
    savePickerInFlightRef.current = true;
    const cleanProjectName = String(projectName || "").trim() || "Untitled node project";

    try {
      const suggestedParent = lastPackageParentPath();
      setSaveStatus("Choosing package folder...");
      setSavePickerNotice("Waiting for the folder picker. Check for a dialog behind Newt.");
      const { response, data } = await systemApi.selectFolder({
        title: "Choose parent folder for this NewtNode workflow package",
        defaultPath: suggestedParent
      });
      setSavePickerNotice("");
      if (!response.ok) {
        if (data.canceled) {
          setSaveStatus("Save As canceled");
          return false;
        }
        throw new Error(data.error || "Could not choose a package folder.");
      }

      const packageParentPath = data.path || "";
      if (!packageParentPath) {
        setSaveStatus("Save As canceled");
        return false;
      }

      rememberPackageParentPath(packageParentPath);
      return saveProjectToSavedWorkflows({ packageParentPath, saveAsPackage: true, name: cleanProjectName });
    } catch (error) {
      setSaveStatus(error.message || "Could not save workflow package.");
      setSavePickerNotice(/timed out/i.test(error.message)
        ? "The folder picker timed out. Your draft is still open. Try Save As again."
        : "Could not open the folder picker. Your draft is still open. Try Save As again.");
      return false;
    } finally {
      savePickerInFlightRef.current = false;
    }
  }

  async function saveProjectToSavedWorkflows(options = {}) {
    try {
      const cleanProjectName = String(options.name || projectName || "").trim() || "Untitled node project";
      const saveNodes = nodesForSave();

      setSaveStatus(options.saveAsPackage ? "Saving workflow package..." : "Saving...");
      const project = await workflowApi.save({
        id: options.saveAsPackage ? null : projectId,
        sourceWorkflowId: options.saveAsPackage ? projectId : "",
        name: cleanProjectName,
        packageParentPath: options.packageParentPath || "",
        packagePath: options.packageParentPath ? "" : options.packagePath || projectPackagePath || "",
        nodes: saveNodes,
        edges,
        groups,
        canvases, activeCanvasId,
        viewport
      });
      setProjectId(project.id);
      setProjectName(project.name);
      setSavedProjectName(project.name);
      const nextPackagePath = project.packagePath || project.package?.rootPath || "";
      setProjectPackagePath(nextPackagePath);
      const savedPath = workflowDisplayPath(project);
      setWorkflowFilePath(savedPath);
      setSaveStatus(savedPath ? `Saved ${savedPath}` : "Saved");
      upsertProject(project);
      let cleanNodes = saveNodes;
      let cleanEdges = edges;
      let cleanGroups = groups;
      let cleanViewport = viewport;
      if (project.graph) {
        const graph = normalizeProjectCanvases({ ...project.graph, ...normalizeEditorGraph(project.graph.nodes || [], project.graph.edges || [], project.graph.groups || []) });
        cleanNodes = graph.nodes;
        cleanEdges = graph.edges;
        cleanGroups = graph.groups;
        cleanViewport = project.graph.viewport || viewport;
        setNodes(graph.nodes);
        setEdges(graph.edges);
        setGroups(graph.groups);
      setCanvases?.(graph.canvases); setActiveCanvasId?.(graph.activeCanvasId);
        setViewport(cleanViewport);
      }
      void loadProjects().catch((error) => {
        console.warn("Could not refresh workflow list after save", error);
      });
      markWorkflowClean({
        nodes: cleanNodes,
        edges: cleanEdges,
        groups: cleanGroups,
        viewport: cleanViewport,
        projectName: project.name,
        projectPackagePath: nextPackagePath
      });
      return true;
    } catch (error) {
      setSaveStatus(error.message);
      return false;
    }
  }

  async function saveProjectToWorkflowFilePath(filePath) {
    const cleanProjectName = String(projectName || "").trim() || "Untitled node project";
    const id = projectId || createNodeId("workflow");
    const fileName = workflowFileNameFromPath(filePath) || localWorkflowFileName || workflowFileNameForProject(cleanProjectName);
    const saveNodes = nodesForSave();
    const workflow = currentWorkflowDocument({
      id,
      name: cleanProjectName,
      fileName,
      graphNodes: saveNodes
    });

    setSaveStatus("Saving...");
    const { response, data } = await systemApi.saveWorkflowFile({
      filePath,
      workflow
    });
    if (!response.ok) {
      throw new Error(data.error || "Could not save workflow JSON.");
    }

    const savedWorkflow = data || workflow;
    const nextPackagePath = savedWorkflow.packagePath || savedWorkflow.package?.rootPath || projectPackagePath || "";
    const savedPath = workflowDisplayPath(savedWorkflow, filePath);
    setProjectId(savedWorkflow.id || id);
    setProjectName(savedWorkflow.name || workflow.name);
    setSavedProjectName(savedWorkflow.name || workflow.name);
    setLocalWorkflowFileName(savedWorkflow.fileName || fileName);
    setProjectPackagePath(nextPackagePath);
    setWorkflowFilePath(savedPath || filePath);
    markWorkflowClean({
      nodes: saveNodes,
      projectName: savedWorkflow.name || workflow.name,
      projectPackagePath: nextPackagePath
    });
    setSaveStatus(`Saved ${savedPath || filePath}`);
    return true;
  }

  async function saveProject() {
    if (saveInFlightRef.current) return saveInFlightRef.current;

    saveInFlightRef.current = (async () => {
      if (localWorkflowHandleRef.current) {
        try {
          setSaveStatus("Saving...");
          await saveProjectToLocalHandle(localWorkflowHandleRef.current);
        } catch (error) {
          setSaveStatus(error.message || "Could not save workflow JSON.");
          return false;
        }
        return true;
      }

      if (isWritableWorkflowJsonPath(workflowFilePath)) {
        try {
          return await saveProjectToWorkflowFilePath(workflowFilePath);
        } catch (error) {
          setSaveStatus(error.message || "Could not save workflow JSON.");
          return false;
        }
      }

      return saveProjectToSavedWorkflows();
    })();

    try {
      return await saveInFlightRef.current;
    } finally {
      saveInFlightRef.current = null;
    }
  }

  async function startNewProject() {
    try {
      if (!(await guardUnsavedWorkflowChange("start a new project"))) return false;

      const graph = normalizeProjectCanvases({ ...normalizeEditorGraph(newProjectNodes, newProjectEdges, newProjectGroups), viewport:newProjectViewport });
      localWorkflowHandleRef.current = null;
      setLocalWorkflowFileName("");
      setProjectId(createWorkflowSessionId());
      setProjectName("Untitled node project");
      setSavedProjectName(null);
      setProjectPackagePath("");
      setWorkflowFilePath("");
      setNodes(graph.nodes);
      setEdges(graph.edges);
      setGroups(graph.groups);
      setCanvases?.(graph.canvases); setActiveCanvasId?.(graph.activeCanvasId);
      setViewport(newProjectViewport);
      setSelectedNodeIds([]);
      setSelectedEdgeId(null);
      clearUndoStack?.();
      setProjectMenuOpen(false);
      setFileMenuOpen(false);
      markWorkflowClean({
        nodes: graph.nodes,
        edges: graph.edges,
        groups: graph.groups,
        canvases: graph.canvases,
        projectName: "Untitled node project",
        projectPackagePath: ""
      });
      setSaveStatus("New project ready");
      return true;
    } catch (error) {
      setSaveStatus(error.message || "Could not start a new project.");
      return false;
    }
  }

  function applyWorkflow(project, sourceLabel = "Loaded") {
    const graph = normalizeProjectCanvases({ ...project.graph, ...normalizeEditorGraph(project.graph?.nodes || [], project.graph?.edges || [], project.graph?.groups || []) });
    const nextProjectName = project.name || "Untitled node project";
    const nextPackagePath = project.packagePath || project.package?.rootPath || "";
    const nextViewport = project.graph?.viewport || { x: 0, y: 0, scale: 1 };
    const displayPath = workflowDisplayPath(project);
    localWorkflowHandleRef.current = null;
    setLocalWorkflowFileName("");
    setProjectId(project.id || createWorkflowSessionId());
    setProjectName(nextProjectName);
    setSavedProjectName(project.name || null);
    setProjectPackagePath(nextPackagePath);
    setWorkflowFilePath(displayPath);
    setNodes(graph.nodes);
    setEdges(graph.edges);
    setGroups(graph.groups);
      setCanvases?.(graph.canvases); setActiveCanvasId?.(graph.activeCanvasId);
    setViewport(nextViewport);
    setSelectedNodeIds([]);
    setSelectedEdgeId(null);
    clearUndoStack?.();
    setProjectMenuOpen(false);
    if (project.autosave?.version) {
      setCleanWorkflowFingerprint(`autosave-recovery:${project.autosave.savedAt || Date.now()}`);
    } else {
      markWorkflowClean({
        nodes: graph.nodes,
        edges: graph.edges,
        groups: graph.groups,
        canvases: graph.canvases,
        projectName: nextProjectName,
        projectPackagePath: nextPackagePath
      });
    }
    const openedLabel = project.autosave?.version ? "Opened autosave" : sourceLabel;
    setSaveStatus(displayPath ? `${openedLabel} ${displayPath}` : openedLabel);
  }

  async function createNewWorkflow() {
    if (!(await guardUnsavedWorkflowChange("start a new workflow"))) return;

    const nextProjectName = "Untitled node project";
    const graph = normalizeProjectCanvases();
    localWorkflowHandleRef.current = null;
    setLocalWorkflowFileName("");
    setProjectId(createWorkflowSessionId());
    setProjectName(nextProjectName);
    setSavedProjectName(null);
    setProjectPackagePath("");
    setWorkflowFilePath("");
    setNodes(graph.nodes);
    setEdges(graph.edges);
    setGroups(graph.groups);
    setCanvases?.(graph.canvases);
    setActiveCanvasId?.(graph.activeCanvasId);
    setViewport(graph.viewport);
    setSelectedNodeIds([]);
    setSelectedEdgeId(null);
    clearUndoStack?.();
    setProjectMenuOpen(false);
    setFileMenuOpen(false);
    markWorkflowClean({
      ...graph,
      projectName: nextProjectName,
      projectPackagePath: ""
    });
    setSaveStatus("New blank workflow");
  }

  async function openWorkflowFile(file) {
    if (!file) return;

    try {
      if (!(await guardUnsavedWorkflowChange("open another workflow"))) return;
      const project = JSON.parse(await file.text());
      if (!project?.graph || !Array.isArray(project.graph.nodes) || !Array.isArray(project.graph.edges)) {
        throw new Error("That JSON file is not a NewtNode workflow.");
      }

      let openedProject = {
        ...project,
        id: project.id || null,
        name: project.name || file.name.replace(/\.json$/i, "") || "Untitled node project",
        fileName: project.fileName || file.name,
        filePath: project.filePath || project.workflowFilePath || project.fullPath || project.path || file.name
      };

      if (openedProject.packagePath || openedProject.package?.rootPath) {
        const registered = await workflowApi.registerPackage({ workflow: openedProject });
        openedProject = registered;
      }

      applyWorkflow(openedProject, "Opened");
      await loadProjects();
    } catch (error) {
      setSaveStatus(error.message || "Could not open workflow.");
    } finally {
      if (workflowFileInputRef.current) {
        workflowFileInputRef.current.value = "";
      }
    }
  }

  function openWorkflowFromBrowserPicker() {
    const input = workflowFileInputRef.current;
    if (!input) {
      setSaveStatus("Workflow file picker is unavailable.");
      return;
    }

    input.value = "";
    setSaveStatus("Choose a workflow JSON...");
    input.click();
  }

  async function openWorkflowFromSystemPicker() {
    try {
      if (!(await guardUnsavedWorkflowChange("open another workflow"))) return;
      const defaultPath = workflowPickerDefaultPath(projectPackagePath);
      setSaveStatus("Opening workflow...");
      const { response, data } = await systemApi.openWorkflowFile(
        {
          title: "Open NewtNode workflow package",
          defaultPath
        },
        "Open workflow"
      );

      if (!response.ok) {
        if (data.canceled) {
          setSaveStatus("Open canceled");
          return;
        }
        throw new Error(data.error || "Could not open workflow.");
      }

      applyWorkflow(data, "Opened");
      rememberOpenedWorkflowPath(data);
      await loadProjects();
    } catch (error) {
      setSaveStatus(error.message || "Could not open workflow.");
    }
  }

  async function openWorkflowPackageFolderFromSystemPicker() {
    try {
      if (!(await guardUnsavedWorkflowChange("open another workflow package"))) return;
      const defaultPath = workflowPickerDefaultPath(projectPackagePath);
      setSaveStatus("Opening workflow package...");
      const { response, data } = await systemApi.openWorkflowFile(
        {
          title: "Open NewtNode workflow package folder",
          defaultPath,
          mode: "folder"
        },
        "Open workflow package"
      );

      if (!response.ok) {
        if (data.canceled) {
          setSaveStatus("Open canceled");
          return;
        }
        throw new Error(data.error || "Could not open workflow package.");
      }

      applyWorkflow(data, "Opened");
      rememberOpenedWorkflowPath(data);
      await loadProjects();
    } catch (error) {
      setSaveStatus(error.message || "Could not open workflow package.");
    }
  }

  async function importWorkflowFromSystemPicker() {
    try {
      const defaultPath = workflowPickerDefaultPath(projectPackagePath);
      setSaveStatus("Importing workflow...");
      const { response, data } = await systemApi.openWorkflowFile(
        {
          title: "Import NewtNode workflow",
          defaultPath
        },
        "Import workflow"
      );

      if (!response.ok) {
        if (data.canceled) {
          setSaveStatus("Import canceled");
          return;
        }
        throw new Error(data.error || "Could not import workflow.");
      }

      importWorkflow(data);
      rememberOpenedWorkflowPath(data);
      await loadProjects();
    } catch (error) {
      setSaveStatus(error.message || "Could not import workflow.");
    }
  }

  async function importWorkflowPackageFolderFromSystemPicker() {
    try {
      const defaultPath = workflowPickerDefaultPath(projectPackagePath);
      setSaveStatus("Importing workflow package...");
      const { response, data } = await systemApi.openWorkflowFile(
        {
          title: "Import NewtNode workflow package folder",
          defaultPath,
          mode: "folder"
        },
        "Import workflow package"
      );

      if (!response.ok) {
        if (data.canceled) {
          setSaveStatus("Import canceled");
          return;
        }
        throw new Error(data.error || "Could not import workflow package.");
      }

      importWorkflow(data);
      rememberOpenedWorkflowPath(data);
      await loadProjects();
    } catch (error) {
      setSaveStatus(error.message || "Could not import workflow package.");
    }
  }

  function importWorkflow(project) {
    // Normalize legacy node types and ports for both import destinations.
    const graph = normalizeProjectCanvases({ ...project.graph, ...normalizeEditorGraph(project.graph?.nodes || [], project.graph?.edges || [], project.graph?.groups || []) });
    if (!graph.nodes.length) {
      setSaveStatus("That workflow has no nodes to import");
      return;
    }

    if (importAsCanvases) {
      importAsCanvases({ name: project.name, graph });
      return;
    }

    const offset = importOffsetForNodes(graph.nodes);
    const { nodes: importedNodes, edges: importedEdges, groups: importedGroups } = remapImportedGraph(graph, offset);

    pushUndoSnapshot();
    setNodes((current) => [...current, ...importedNodes]);
    setEdges((current) => dedupeEdges([...current, ...importedEdges]));
    setGroups((current) => [...current, ...importedGroups]);
    setSelectedNodeIds(importedNodes.map((node) => node.id));
    setSelectedEdgeId(null);
    setProjectMenuOpen(false);
    setFileMenuOpen(false);
    setSaveStatus(`Imported ${project.name || "workflow"} into a clear canvas area`);
  }

  async function loadProject(id) {
    if (!id) return;

    try {
      if (!(await guardUnsavedWorkflowChange("load another workflow"))) return;
      const selectedProject = projects.find((project) => project.id === id || project.fileName === id);
      const fileName = selectedProject?.registryFileName || selectedProject?.fileName || id;
      const project = await workflowApi.open(fileName);
      applyWorkflow(project, "Loaded");
    } catch (error) {
      setSaveStatus(error.message);
    }
  }

  async function deleteProject(project) {
    try {
      const nextProjects = await workflowApi.remove(project.registryFileName || project.fileName || project.id);
      setProjects(nextProjects);
      if (projectId === project.id) {
        setProjectId(createWorkflowSessionId());
        setProjectName("Untitled node project");
        setSavedProjectName(null);
        setProjectPackagePath("");
        setWorkflowFilePath("");
      }
      setProjectMenuOpen(false);
      setSaveStatus("Workflow removed from dropdown");
    } catch (error) {
      setSaveStatus(error.message);
    }
  }

  return {
    workflowFileInputRef,
    projects,
    selectedProjectName,
    saveStatus,
    savePickerNotice,
    setSaveStatus,
    unsavedPrompt,
    resolveUnsavedWorkflowPrompt,
    currentWorkflowPath,
    hasUnsavedChanges,
    workflowRequestContext,
    appendWorkflowContextToForm,
    loadProjects,
    createNewWorkflow,
    saveProject,
    startNewProject,
    saveProjectAsLocalFile,
    openWorkflowFile,
    openWorkflowFromBrowserPicker,
    openWorkflowFromSystemPicker,
    openWorkflowPackageFolderFromSystemPicker,
    importWorkflowFromSystemPicker,
    importWorkflowPackageFolderFromSystemPicker,
    loadProject,
    deleteProject
  };
}
