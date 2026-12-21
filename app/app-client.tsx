"use client";
import { useState } from "react";
import { uploadDocument } from "./lib/upload-document";
import { validateDocuments } from "./lib/upload-limits";
import FileDropZone from "./components/file-drop-zone";
import dynamic from "next/dynamic";
const CatalogoProdutos = dynamic(() => import("./components/catalogo-produtos"));
import CositStatus from "./components/cosit-status";
import EcicsEvidence, { EcicsSource, type EcicsAvailability } from "./components/ecics-evidence";
import UserSession from "./components/user-session";
import TriagemLote from "./components/triagem-lote";
import type { ClassificationReport } from "./lib/classification-report";

type ClassificationResult = { classificacao:string; ncm:string; confianca:number; descricaoAduaneira:string; justificativa:string; informacoesPendentes:string };
const bases = [["Brasil","NCM, NESH e RFB","Prioritária"],["Internacional","OMA, UE, EUA, Canadá e Japão","Comparativa"],["Contencioso","CARF e precedentes","Complementar"]];

export default function ClassificadorApp({ user, cosit, ecics }: { user: { displayName: string; email: string }; cosit: { abstracts: number; collectedAt: string }; ecics: EcicsAvailability }) {
  const [loading,setLoading]=useState(false); const [files,setFiles]=useState<File[]>([]);
  const [result,setResult]=useState<ClassificationResult|null>(null); const [error,setError]=useState("");
  const [progress,setProgress]=useState("");
  const [reportSnapshot,setReportSnapshot]=useState<ClassificationReport|null>(null);
  const [exporting,setExporting]=useState<"pdf"|"docx"|null>(null);
  const [exportError,setExportError]=useState("");
  const [aba,setAba]=useState<"individual"|"lote"|"catalogo">("individual");
  const [catalogoSeed,setCatalogoSeed]=useState({ncm:"",descricao:"",id:0});
  const [descricao,setDescricao]=useState("");
  const analisar=async()=>{
    if(loading)return;
    setLoading(true);setError("");setResult(null);setReportSnapshot(null);setExportError("");
    const tokens:string[]=[];

    try{
      for(let index=0;index<files.length;index+=1){
        const file=files[index];
        const label=`Documento ${index+1} de ${files.length} · ${file.name}`;
        setProgress("Lendo "+label);
        let copy:File;
        try {
          copy=new File([await file.arrayBuffer()],file.name,{type:file.type});
        } catch {
          throw new Error(label+": não foi possível abrir o arquivo. Salve uma cópia local e selecione-a novamente.");
        }
        for(let attempt=1;attempt<=3;attempt++){
          try {
            tokens.push(await uploadDocument(copy,percent=>setProgress(label+" · "+percent+"%"+(attempt>1?" · tentativa "+attempt:""))));
            break;
          } catch(error){
            const message=error instanceof Error?error.message:"Falha no envio.";
            if(!/failed to fetch|networkerror|load failed/i.test(message)) throw new Error(label+": "+message);
            if(attempt===3) throw new Error(label+": conexão interrompida após três tentativas de envio.");
            await new Promise(resolve=>setTimeout(resolve,1000*attempt));
          }
        }
      }
      const runStage=async(stage:string,extra:Record<string,string>={})=>{
        const label=stage==="read"?"Leitura técnica dos anexos":"Classificação fiscal";
        setProgress(label+"…");
        let response:Response,raw:string;
        try{
          response=await fetch("/api/classificar",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({descricao,documentos:tokens,stage,...extra})});
          raw=await response.text();
        }catch{throw new Error(label+": conexão interrompida enquanto aguardava a resposta do servidor.")}
        let data:any;
        try{data=JSON.parse(raw)}catch{throw new Error(label+(response.status===504?": tempo de processamento esgotado.":": resposta incompleta do servidor."))}
        if(!response.ok)throw new Error(data.error||label+": falha no servidor.");
        return data;
      };
      let data=await runStage(tokens.length?"read":"single");
      if(data.evidence && data.proof){
        data=await runStage("finish",{evidence:data.evidence,proof:data.proof});
      }
      if(!data.result)throw new Error("A classificação não retornou um resultado completo.");
      setResult(data.result);
      setReportSnapshot({result:data.result,description:descricao,filenames:files.map(file=>file.name),analyzedAt:new Date().toISOString(),analyst:user.displayName+" ("+user.email+")",responseId:data.responseId,retrievedSources:data.retrievedSources,cositMetadata:data.cositMetadata,ecics:data.ecics});
    }catch(problem){
      if(tokens.length){void fetch("/api/arquivos",{method:"DELETE",headers:{"Content-Type":"application/json"},body:JSON.stringify({tokens})}).catch(()=>undefined)}
      setError(problem instanceof Error?problem.message:"Erro inesperado.");
    }finally{setLoading(false);setProgress("")}
  };
  const adicionar=(list:FileList|File[]|null)=>{
    if(!list)return;
    const incoming=Array.from(list);
    const unique=incoming.filter(file=>!files.some(item=>item.name===file.name&&item.size===file.size&&item.lastModified===file.lastModified));
    const next=[...files,...unique];
    try{validateDocuments(next);setFiles(next);setError("")}
    catch(problem){setError(problem instanceof Error?problem.message:"Não foi possível anexar os documentos.")}
  };
  const tamanho=(bytes:number)=>bytes<1024*1024?`${Math.max(1,Math.round(bytes/1024))} KB`:`${(bytes/1024/1024).toFixed(1)} MB`;
  const exportar=async(format:"pdf"|"docx")=>{
    if(!reportSnapshot||exporting)return;
    setExporting(format);setExportError("");
    try{
      if(format==="pdf"){
        const {downloadClassificationPdf}=await import("./lib/classification-pdf");
        await downloadClassificationPdf(reportSnapshot);
      }else{
        const {downloadClassificationWord}=await import("./lib/classification-word");
        await downloadClassificationWord(reportSnapshot);
      }
    }catch{setExportError("Não foi possível gerar o relatório. Tente novamente; o resultado permanece disponível.")}
    finally{setExporting(null)}
  };
  return <main>
    <header className="topbar"><div className="brand"><img src="/grupo-portorium.png" alt="Grupo Portorium"/></div><div className="productName"><span>Classificador</span> Vetorial</div><UserSession user={user} /></header>
    <section className="workspace">
      <aside className="sidebar"><button className="newAnalysis" onClick={()=>{setAba("individual");setResult(null);setError("");setDescricao("");setFiles([])}}>＋ Nova análise</button><nav><button type="button" className={aba==="individual"?"active":""} onClick={()=>setAba("individual")}>⌕ Analisar mercadoria</button><button type="button" className={aba==="lote"?"active":""} onClick={()=>setAba("lote")}>▤ Triagem em lote</button><button type="button" className={aba==="catalogo"?"active":""} onClick={()=>setAba("catalogo")}>▦ Catálogo de Produtos</button></nav>{aba==="individual"&&<><div className="sourceTitle">BASES CONSULTADAS</div>{bases.map(([country,detail,kind])=><div className="source" key={country}><span className="sourceDot"/><div><strong>{country}</strong><small>{detail}</small><em>{kind}</em></div></div>)}<CositStatus initial={cosit}/><EcicsSource status={ecics}/><div className="security"><span>◆</span><p><strong>Arquitetura RAG controlada</strong>Consulta orientada por bases vetoriais selecionadas, com chave protegida no servidor e revisão humana indispensável.</p></div></>}</aside>
      <div className="content"><div hidden={aba!=="catalogo"}><CatalogoProdutos key={catalogoSeed.id} initialNcm={catalogoSeed.ncm} initialDescricao={catalogoSeed.descricao} analyst={user.displayName+" ("+user.email+")"}/></div><div hidden={aba!=="lote"}><TriagemLote onAprofundar={(info)=>{setDescricao(info);setResult(null);setError("");setFiles([]);setAba("individual");window.scrollTo({top:0,behavior:"smooth"})}}/></div><div hidden={aba!=="individual"}>
        <div className="intro"><div><span className="eyebrow">TECNOLOGIA PORTORIUM PARA CLASSIFICAÇÃO FISCAL</span><h1>Identifique. Fundamente.<br/><i>Decida com segurança.</i></h1></div><div className="architectureSeal"><span>◆</span><div><strong>RAG + base vetorial curada</strong><small>Respostas ancoradas em fontes selecionadas</small></div></div></div>
        <section className="protectionPanel"><div><span>01</span><p><strong>Dados protegidos</strong>A chave permanece no servidor. Dados enviados pela API não são usados para treinar modelos da OpenAI por padrão.</p></div><div><span>02</span><p><strong>Conhecimento delimitado</strong>A recuperação aumentada por contexto (RAG) prioriza a base vetorial especializada antes da resposta.</p></div><div><span>03</span><p><strong>Controle de alucinações</strong>Fontes selecionadas, saída estruturada e validação humana reduzem — mas não eliminam — respostas incorretas.</p></div></section>
        <section className="inputCard"><label>Descreva a mercadoria ou cole as informações técnicas</label><textarea id="descricao" value={descricao} onChange={event=>setDescricao(event.target.value)} placeholder="Ex.: nome técnico, número CAS (se conhecido), composição, pureza, função, apresentação e demais características conhecidas."/><FileDropZone accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.md,.png,.jpg,.jpeg,.webp" label="Documentos da mercadoria" disabled={loading} onFiles={adicionar} onError={setError}><input id="documentos" className="fileInput" type="file" multiple disabled={loading} accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.md,.png,.jpg,.jpeg,.webp" onChange={event=>{adicionar(event.target.files);event.target.value=""}}/></FileDropZone>{files.length>0&&<div className="fileList"><div className="fileSummary"><strong>{files.length} {files.length===1?"documento selecionado":"documentos selecionados"}</strong><span>{loading?progress:"Prontos para análise"}</span></div>{files.map((file,index)=><div className="fileItem" key={`${file.name}-${file.size}-${file.lastModified}-${index}`}><span className="fileIcon">▤</span><p><strong>{file.name}</strong><small>{tamanho(file.size)}</small></p><button type="button" disabled={loading} aria-label={`Remover ${file.name}`} onClick={()=>setFiles(current=>current.filter((_,position)=>position!==index))}>×</button></div>)}</div>}<div className="inputFooter"><label htmlFor="documentos" className="attach">＋ Anexar documentos</label><span>Até 10 arquivos · 100 MB por documento e no conjunto · planilhas e imagens: menos de 50 MB</span><button type="button" className="analyze" onClick={analisar} disabled={loading}>{loading?(progress||"Preparando análise…"):files.length?`Analisar com ${files.length} ${files.length===1?"anexo":"anexos"} →`:"Analisar mercadoria →"}</button></div></section>
        {error&&<div className="apiError"><strong>Não foi possível concluir</strong><span>{error}</span></div>}
        {result&&reportSnapshot&&<div className="reportDownloads"><strong>Parecer da classificação</strong><button type="button" disabled={!!exporting} onClick={()=>exportar("pdf")}>{exporting==="pdf"?"Gerando PDF…":"Baixar PDF"}</button><button type="button" disabled={!!exporting} onClick={()=>exportar("docx")}>{exporting==="docx"?"Gerando Word…":"Baixar Word"}</button><button type="button" disabled={loading} onClick={()=>{setCatalogoSeed({ncm:result.ncm,descricao,id:catalogoSeed.id+1});setAba("catalogo");window.scrollTo({top:0,behavior:"smooth"})}}>Preparar cadastro no Catálogo</button>{exportError&&<p role="alert">{exportError}</p>}</div>}
        {result?<section className="resultArea"><div className="resultTitle"><div><span className="tag">RESULTADO DA PESQUISA VETORIAL</span><h2>Análise técnica assistida</h2></div><div className="score"><span>CONFIANÇA ESTIMADA</span><strong>{result.confianca}%</strong><div><i style={{width:`${result.confianca}%`}}/></div><small>Indicador do modelo, não garantia de acerto</small></div></div><div className="resultGrid"><article className="answerCard classificationCard"><span className="cardNumber">01</span><div className="cardLabel">SUGESTÃO DE CLASSIFICAÇÃO</div><div className="ncm">{result.ncm||"NCM não determinada"}</div><p>{result.classificacao}</p></article><article className="answerCard"><span className="cardNumber">02</span><div className="cardLabel">DESCRIÇÃO ADUANEIRA · CATÁLOGO DE PRODUTOS</div><p>{result.descricaoAduaneira}</p></article><article className="answerCard"><span className="cardNumber">03</span><div className="cardLabel">JUSTIFICATIVA DA CLASSIFICAÇÃO</div><p>{result.justificativa}</p>{result.informacoesPendentes&&<div className="pending"><strong>Informações pendentes</strong>{result.informacoesPendentes}</div>}</article></div></section>:<section className="emptyResult"><span>⌕</span><h3>Aguardando uma mercadoria</h3><p>Informe as características ou anexe os documentos para iniciar a pesquisa nas bases de classificação fiscal.</p></section>}
        {result && <EcicsEvidence evidence={reportSnapshot?.ecics}/>}
        <section className="legalDisclaimer"><span>!</span><div><strong>Aviso jurídico sobre a classificação indicada</strong><p>Este resultado é uma indicação técnica assistida e não constitui decisão da administração tributária, parecer jurídico ou garantia de enquadramento fiscal. Para obter manifestação formal da Receita Federal do Brasil sobre a classificação de uma mercadoria específica, deve ser apresentada consulta nos termos da <b>Instrução Normativa RFB nº 2.057, de 9 de dezembro de 2021</b>. A proteção jurídica depende de consulta eficaz, formulada com observância de todos os requisitos normativos, e cada processo deve referir-se a um único produto.</p></div></section>
        <footer>Classificador Vetorial Portorium · Tecnologia aplicada à conformidade aduaneira <span>Análise assistida</span></footer></div>
      </div>
    </section>
  </main>
}
